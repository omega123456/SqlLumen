import { stepGroupKey } from '../../stores/ai-store/step-group-preferences'
import type { TimelineEntry } from './chat-timeline'
import {
  describeEvidence,
  toolCallKind,
  type EvidenceItem,
  type ToolCallKind,
} from './tool-evidence-model'

const MIN_GROUPED_CALLS = 3
const COUNT_SEPARATOR = ' · '
const FAILED_STATES = new Set<EvidenceItem['state']>(['failed', 'timedOut', 'unavailable'])

export interface StepRound {
  round: number
  thinking: string
  interimText: string
  calls: EvidenceItem[]
}

export interface StepGroupEntry {
  kind: 'steps'
  key: string
  rounds: StepRound[]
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
  return isPrologue(entry) || staysAfterGroup(entry)
}

type StepEntry = Extract<TimelineEntry, { kind: 'evidence' | 'assistant' }>

function stepRound(rounds: Map<number, StepRound>, entry: StepEntry): StepRound {
  const previous = rounds.get(entry.round)
  if (previous) return previous
  const round: StepRound = { round: entry.round, thinking: '', interimText: '', calls: [] }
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
  const group: StepGroupEntry = {
    kind: 'steps',
    key: stepGroupKey(calls[0].item.callId),
    rounds: rounds,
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

function liveHeadline(calls: EvidenceItem[]): string {
  const runningCall = calls.find((call) => call.state === 'running')
  return runningCall ? describeEvidence(runningCall) : 'Thinking…'
}

export function stepGroupSummary({ rounds, live }: StepGroupEntry) {
  const calls = rounds.flatMap((round) => round.calls)
  const failures = calls.filter((call) => FAILED_STATES.has(call.state))
  const stepCount = rounds.filter((round) => round.calls.length > 0).length
  const steps = counted(stepCount, { singular: 'step', plural: 'steps' })
  const callCount = counted(calls.length, { singular: 'call', plural: 'calls' })
  const failed = failures.length > 0 ? `${failures.length} failed` : null
  const settledWithFailures = failed !== null && !calls.some((call) => call.state === 'running')
  const title = live ? liveHeadline(calls) : steps
  const name = (live ? [title, failed] : [title, callCount, failed]).filter(Boolean).join(', ')
  return {
    title: title,
    name: name,
    calls: live ? null : `${COUNT_SEPARATOR}${callCount}`,
    failed: failed ? `${COUNT_SEPARATOR}${failed}` : null,
    counts: countsByKind(calls),
    announcement: settledWithFailures ? `Finished: ${steps}, ${failed}` : '',
  }
}
