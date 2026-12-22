import type { ReadSummary, RowCount } from '../../../lib/ai-commands'
import { formatShortSeconds } from '../../../lib/elapsed-time'
import type { FinishedOperation, WaitingPhase } from '../../../stores/ai-store/sessions'
import { needsApproval, queryStatus, rowsText, type QueryStatus } from '../query-status'
import { isFailedCall } from '../tool-evidence-model'
import { allRows, isCallRow, type CallRow, type ConversationTurn } from './conversation-turns'

const PART_SEPARATOR = ' · '
const CLAUSE_SEPARATOR = ', '
const NO_DATA_READ = 'no data read'
const THOUGHT_ONLY = 'Thought before answering'
const PAUSED = 'Paused for your decision'
const THINKING = 'Thinking…'

export const PHASE_LABELS: Record<WaitingPhase, string> = {
  investigating: 'Investigating…',
  finalAnswer: 'Writing the answer…',
  reviewingMemories: 'Reviewing memories…',
  summarising: 'Summarising earlier messages…',
}

const STATUSES_WITHOUT_A_RUN = new Set<QueryStatus>(['needs approval', 'rejected', 'not run'])

export interface TurnSummary {
  text: string
  failures: string | null
}

interface CountNoun {
  singular: string
  plural: string
}

const STEP: CountNoun = { singular: 'step', plural: 'steps' }
const QUERY: CountNoun = { singular: 'query', plural: 'queries' }
const MEMORY: CountNoun = { singular: 'memory', plural: 'memories' }

function counted(count: number, { singular, plural }: CountNoun): string {
  return `${count} ${count === 1 ? singular : plural}`
}

function capitalised(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`
}

function failedCallCount(calls: CallRow[]): number {
  return calls.filter((call) => isFailedCall(call.item)).length
}

function finishedQueries(calls: CallRow[]): FinishedOperation[] {
  return calls.flatMap(({ review }) => {
    if (!review?.finished) return []
    if (STATUSES_WITHOUT_A_RUN.has(queryStatus(review))) return []
    return [review.finished]
  })
}

function totalRows(queries: FinishedOperation[]): RowCount {
  const counts = queries.flatMap(({ metrics }) => (metrics.rows ? [metrics.rows] : []))
  return {
    returned: counts.reduce((total, rows) => total + rows.returned, 0),
    more: counts.some((rows) => rows.more),
  }
}

function totalElapsedMs(queries: FinishedOperation[]): number {
  return queries.reduce((total, { metrics }) => total + (metrics.elapsedMs ?? 0), 0)
}

function queryParts(queries: FinishedOperation[]): string[] {
  const rows = rowsText(totalRows(queries))
  const count = counted(queries.length, QUERY)
  return [`${count}${CLAUSE_SEPARATOR}${rows}`, formatShortSeconds(totalElapsedMs(queries))]
}

function recordedReadParts({ successful, limited, unsuccessful }: ReadSummary): string[] {
  const reads = successful + unsuccessful
  if (reads === 0) return [NO_DATA_READ]
  const count = counted(reads, QUERY)
  if (limited === 0) return [count]
  return [`${count}${CLAUSE_SEPARATOR}${limited} limited`]
}

function dataParts(turn: ConversationTurn, calls: CallRow[]): string[] {
  const queries = finishedQueries(calls)
  if (queries.length > 0) return queryParts(queries)
  if (calls.length > 0) return [NO_DATA_READ]
  if (turn.readSummary) return recordedReadParts(turn.readSummary)
  return []
}

function skillParts(turn: ConversationTurn): string[] {
  return turn.rows.flatMap((row) => (row.kind === 'skill' ? [`/${row.run.name}`] : []))
}

function memoryParts(turn: ConversationTurn): string[] {
  return turn.rows.flatMap((row) =>
    row.kind === 'memories' ? [counted(row.memories.length, MEMORY)] : []
  )
}

function failureText(turn: ConversationTurn, calls: CallRow[]): string | null {
  const failed = failedCallCount(calls)
  if (failed > 0) return `${failed} failed`
  if (calls.length > 0) return null
  const unsuccessful = turn.readSummary?.unsuccessful ?? 0
  return unsuccessful > 0 ? `${unsuccessful} unsuccessful` : null
}

export function finishedSummary(turn: ConversationTurn): TurnSummary {
  const calls = turn.rows.filter(isCallRow)
  const steps = calls.length > 0 ? [counted(calls.length, STEP)] : []
  const parts = [...steps, ...dataParts(turn, calls), ...skillParts(turn), ...memoryParts(turn)]
  const text = parts.length > 0 ? capitalised(parts.join(PART_SEPARATOR)) : THOUGHT_ONLY
  return { text: text, failures: failureText(turn, calls) }
}

function isAwaitingDecision({ review }: CallRow): boolean {
  if (!review) return false
  return needsApproval(review)
}

export function isPausedForDecision(turn: ConversationTurn): boolean {
  return allRows(turn).filter(isCallRow).some(isAwaitingDecision)
}

function workingText(turn: ConversationTurn, calls: CallRow[]): string {
  if (isPausedForDecision(turn)) return PAUSED
  const phase = turn.waiting?.phase
  if (phase) return PHASE_LABELS[phase]
  if (calls.length > 0) return `Working${PART_SEPARATOR}step ${calls.length}`
  return THINKING
}

export function workingSummary(turn: ConversationTurn): TurnSummary {
  const calls = turn.rows.filter(isCallRow)
  return { text: workingText(turn, calls), failures: failureText(turn, calls) }
}

function timedOutClause(calls: CallRow[]): string[] {
  const timedOut = calls.filter(({ review }) => review && queryStatus(review) === 'timed out')
  if (timedOut.length === 0) return []
  return [`${counted(timedOut.length, QUERY)} timed out`]
}

export function finishAnnouncement(turn: ConversationTurn): string {
  const calls = turn.rows.filter(isCallRow)
  const failed = failedCallCount(calls)
  if (failed === 0) return ''
  if (calls.some((call) => call.item.state === 'running')) return ''
  const clauses = [counted(calls.length, STEP), `${failed} failed`, ...timedOutClause(calls)]
  return `Finished: ${clauses.join(CLAUSE_SEPARATOR)}`
}
