import { stepGroupKey } from '../../stores/ai-store/step-group-preferences'
import type { TimelineEntry } from './chat-timeline'
import {
  queryCallIds,
  queryStatus,
  querySummary,
  querySummaryText,
  queryTimedOutCount,
} from './query-step-summary'
import {
  describeEvidence,
  isFailedCall,
  toolCallKind,
  type EvidenceItem,
  type ToolCallKind,
} from './tool-evidence-model'

const MIN_GROUPED_CALLS = 3
const COUNT_SEPARATOR = ' · '

export type ReviewEntry = Extract<TimelineEntry, { kind: 'review' }>
export type NoticeEntry = Extract<TimelineEntry, { kind: 'notice' }>

export interface StepRound {
  round: number
  thinking: string
  interimText: string
  calls: EvidenceItem[]
  notices: NoticeEntry[]
}

export interface StepGroupEntry {
  kind: 'steps'
  key: string
  rounds: StepRound[]
  queries: Record<string, ReviewEntry>
  pinned: ReviewEntry[]
  live: boolean
  currentRound: number | null
  streamingThinking: boolean
}

interface LiveGroupContext {
  currentRound: number | null
}

function isPrologue(entry: TimelineEntry): entry is Extract<TimelineEntry, { kind: 'assistant' }> {
  return entry.kind === 'assistant' && entry.role === 'prologue'
}

function staysAfterGroup(entry: TimelineEntry): boolean {
  if (entry.kind === 'waiting') return true
  if (entry.kind === 'readSummary') return true
  return entry.kind === 'assistant' && entry.provisional === true
}

function belongsToRun(entry: TimelineEntry): boolean {
  if (entry.kind === 'evidence') return true
  if (entry.kind === 'review') return true
  if (entry.kind === 'notice') return true
  return isPrologue(entry) || staysAfterGroup(entry)
}

export function reviewCallId(review: ReviewEntry): string | undefined {
  return review.operation?.identity.call ?? review.approval?.request.identity.call
}

function isReview(entry: TimelineEntry): entry is ReviewEntry {
  return entry.kind === 'review'
}

interface RunReviews {
  queries: Record<string, ReviewEntry>
  pinned: ReviewEntry[]
}

function runReviews(run: TimelineEntry[]): RunReviews {
  const reviews = run.filter(isReview)
  const queries: Record<string, ReviewEntry> = {}
  for (const review of reviews) {
    const callId = reviewCallId(review)
    if (review.finished && callId) queries[callId] = review
  }
  return { queries: queries, pinned: reviews.filter((review) => !review.finished) }
}

type StepEntry = Extract<TimelineEntry, { kind: 'evidence' | 'assistant' | 'notice' }>

function stepRound(rounds: Map<number, StepRound>, entry: StepEntry): StepRound {
  const previous = rounds.get(entry.round)
  if (previous) return previous
  const round: StepRound = {
    round: entry.round,
    thinking: '',
    interimText: '',
    calls: [],
    notices: [],
  }
  rounds.set(entry.round, round)
  return round
}

function roundsOf(run: TimelineEntry[]): StepRound[] {
  const rounds = new Map<number, StepRound>()
  for (const entry of run) {
    if (entry.kind === 'evidence') {
      stepRound(rounds, entry).calls.push(entry.item)
      continue
    }
    if (entry.kind === 'notice') {
      stepRound(rounds, entry).notices.push(entry)
      continue
    }
    if (!isPrologue(entry)) continue
    const round = stepRound(rounds, entry)
    round.thinking += entry.thinking
    round.interimText += entry.text
  }
  return [...rounds.values()]
}

function isEvidence(entry: TimelineEntry): entry is Extract<TimelineEntry, { kind: 'evidence' }> {
  return entry.kind === 'evidence'
}

function isStreamingThinking(entry: TimelineEntry, round: number | null): boolean {
  if (!isPrologue(entry)) return false
  return entry.streaming && entry.round === round && entry.thinking !== ''
}

function groupedRun(run: TimelineEntry[], context: LiveGroupContext | null): TimelineEntry[] {
  const calls = run.filter(isEvidence)
  if (calls.length < MIN_GROUPED_CALLS) return run
  const live = context !== null
  const rounds = roundsOf(run)
  const lastRound = rounds[rounds.length - 1]
  const currentRound = context?.currentRound ?? lastRound?.round ?? null
  const { queries, pinned } = runReviews(run)
  const group: StepGroupEntry = {
    kind: 'steps',
    key: stepGroupKey(calls[0].item.callId),
    rounds: rounds,
    queries: queries,
    pinned: pinned,
    live: live,
    currentRound: currentRound,
    streamingThinking: live && run.some((entry) => isStreamingThinking(entry, currentRound)),
  }
  const trailing = run.filter(
    (entry) => staysAfterGroup(entry) && !(live && entry.kind === 'waiting')
  )
  return [group, ...trailing]
}

export function groupStepRuns(
  entries: TimelineEntry[],
  context: LiveGroupContext | null
): TimelineEntry[] {
  const grouped: TimelineEntry[] = []
  let run: TimelineEntry[] = []
  for (const entry of entries) {
    if (belongsToRun(entry)) {
      run.push(entry)
      continue
    }
    grouped.push(...groupedRun(run, null), entry)
    run = []
  }
  grouped.push(...groupedRun(run, context))
  return grouped
}

interface CountNoun {
  singular: string
  plural: string
}

const COUNT_NOUNS: Record<ToolCallKind, CountNoun> = {
  search: { singular: 'search', plural: 'searches' },
  read: { singular: 'read', plural: 'reads' },
  query: { singular: 'query', plural: 'queries' },
  memory: { singular: 'memory change', plural: 'memory changes' },
  external: { singular: 'external call', plural: 'external calls' },
  other: { singular: 'other step', plural: 'other steps' },
}

function counted(count: number, { singular, plural }: CountNoun): string {
  return `${count} ${count === 1 ? singular : plural}`
}

function countsByKind(calls: EvidenceItem[]): string {
  const counts = new Map<ToolCallKind, number>()
  for (const call of calls) {
    const kind = toolCallKind(call.tool)
    counts.set(kind, (counts.get(kind) ?? 0) + 1)
  }
  return [...counts]
    .sort(([, firstCount], [, secondCount]) => secondCount - firstCount)
    .map(([kind, count]) => counted(count, COUNT_NOUNS[kind]))
    .join(COUNT_SEPARATOR)
}

const QUERY_NOUN: CountNoun = { singular: 'query', plural: 'queries' }

function liveHeadline(calls: EvidenceItem[]): string {
  const runningCall = calls.find((call) => call.state === 'running')
  return runningCall ? describeEvidence(runningCall) : 'Thinking…'
}

function awaitsApproval(group: StepGroupEntry): boolean {
  return group.pinned.some((review) => queryStatus(review) === 'needs approval')
}

function liveTitle(group: StepGroupEntry, calls: EvidenceItem[]): string {
  if (awaitsApproval(group)) return 'Waiting for your approval'
  return liveHeadline(calls)
}

function timedOutClause(group: StepGroupEntry): string | null {
  const timedOut = queryTimedOutCount(group)
  if (timedOut === 0) return null
  return `${counted(timedOut, QUERY_NOUN)} timed out`
}

interface SettledCounts {
  steps: string
  failed: string | null
  running: boolean
}

function finishAnnouncement(group: StepGroupEntry, { steps, failed, running }: SettledCounts) {
  if (failed === null) return ''
  if (running) return ''
  const clauses = [steps, failed, timedOutClause(group)].filter(Boolean)
  return `Finished: ${clauses.join(', ')}`
}

export function stepGroupSummary(group: StepGroupEntry) {
  const { rounds, live } = group
  const calls = rounds.flatMap((round) => round.calls)
  const queryIds = queryCallIds(group)
  const otherCalls = calls.filter((call) => !queryIds.has(call.callId))
  const failures = calls.filter(isFailedCall)
  const stepCount = rounds.filter((round) => round.calls.length > 0).length
  const steps = counted(stepCount, { singular: 'step', plural: 'steps' })
  const callCount = counted(calls.length, { singular: 'call', plural: 'calls' })
  const failed = failures.length > 0 ? `${failures.length} failed` : null
  const running = calls.some((call) => call.state === 'running')
  const title = live ? liveTitle(group, calls) : steps
  const queries = querySummary(group)
  const queryText = queries ? querySummaryText(queries) : null
  const nameParts = live ? [title, failed, queryText] : [title, callCount, failed, queryText]
  return {
    title: title,
    name: nameParts.filter(Boolean).join(', '),
    calls: live ? null : `${COUNT_SEPARATOR}${callCount}`,
    failed: failed ? `${COUNT_SEPARATOR}${failed}` : null,
    queries: queries,
    counts: countsByKind(otherCalls),
    announcement: finishAnnouncement(group, { steps: steps, failed: failed, running: running }),
  }
}
