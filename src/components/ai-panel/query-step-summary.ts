import type { OperationMetrics, OperationTerminal, RowCount } from '../../lib/ai-commands'
import { formatShortSeconds, formatTimeLimit } from '../../lib/elapsed-time'
import { reviewCallId, type ReviewEntry, type StepGroupEntry } from './step-groups'

export type QueryTone = 'attention' | 'warning' | 'neutral'

export type QueryStatus =
  | 'needs approval'
  | 'running'
  | 'failed'
  | 'timed out'
  | 'rejected'
  | 'stopped'
  | 'not run'
  | 'completed'

const QUERY_STATUS_ORDER: QueryStatus[] = [
  'needs approval',
  'running',
  'failed',
  'timed out',
  'rejected',
  'stopped',
  'not run',
  'completed',
]

export const QUERY_TONES: Record<QueryStatus, QueryTone> = {
  'needs approval': 'attention',
  running: 'neutral',
  failed: 'warning',
  'timed out': 'warning',
  rejected: 'neutral',
  stopped: 'neutral',
  'not run': 'neutral',
  completed: 'neutral',
}

const TERMINAL_STATUSES: Record<OperationTerminal['terminal'], QueryStatus> = {
  completed: 'completed',
  failed: 'failed',
  timedOut: 'timed out',
  rejected: 'rejected',
  cancelled: 'stopped',
  stopped: 'stopped',
  invalidated: 'not run',
  abandoned: 'not run',
}

const METRICS_SEPARATOR = ' · '
const CLAUSE_SEPARATOR = ', '
const ESCAPED_BACKTICK = '``'
const BACKTICK = '`'
const IDENTIFIER_QUOTES = /``|`/g

export interface QueryClause {
  status: QueryStatus
  text: string
  tone: QueryTone
}

export interface QuerySummary {
  heading: string
  clauses: QueryClause[]
}

function awaitsDecision(review: ReviewEntry): boolean {
  const state = review.operation?.state.state ?? 'awaitingApproval'
  return review.approval !== null && state === 'awaitingApproval'
}

export function queryStatus(review: ReviewEntry): QueryStatus {
  if (review.finished) return TERMINAL_STATUSES[review.finished.terminal.terminal]
  if (awaitsDecision(review)) return 'needs approval'
  return 'running'
}

function groupReviews(group: StepGroupEntry): ReviewEntry[] {
  return [...Object.values(group.queries), ...group.pinned]
}

function statusCounts(reviews: ReviewEntry[]): Map<QueryStatus, number> {
  const counts = new Map<QueryStatus, number>()
  for (const review of reviews) {
    const status = queryStatus(review)
    counts.set(status, (counts.get(status) ?? 0) + 1)
  }
  return counts
}

function queryCount(count: number): string {
  return `${count} ${count === 1 ? 'query' : 'queries'}`
}

export function querySummary(group: StepGroupEntry): QuerySummary | null {
  const reviews = groupReviews(group)
  if (reviews.length === 0) return null
  const counts = statusCounts(reviews)
  const clauses = QUERY_STATUS_ORDER.filter((status) => counts.has(status)).map((status) => ({
    status: status,
    text: `${counts.get(status)} ${status}`,
    tone: QUERY_TONES[status],
  }))
  return { heading: queryCount(reviews.length), clauses: clauses }
}

export function querySummaryText(summary: QuerySummary): string {
  const clauses = summary.clauses.map((clause) => clause.text).join(CLAUSE_SEPARATOR)
  return `${summary.heading}: ${clauses}`
}

export function queryTimedOutCount(group: StepGroupEntry): number {
  return groupReviews(group).filter((review) => queryStatus(review) === 'timed out').length
}

export function queryCallIds(group: StepGroupEntry): Set<string> {
  const pinnedIds = group.pinned.map(reviewCallId).filter((callId) => callId !== undefined)
  return new Set([...Object.keys(group.queries), ...pinnedIds])
}

function rowsText(rows: RowCount): string {
  if (rows.more) return `${rows.returned}+ rows`
  if (rows.returned === 1) return '1 row'
  return `${rows.returned} rows`
}

function elapsedText(elapsedMs: number, timeLimit: number | null): string {
  const elapsed = formatShortSeconds(elapsedMs)
  if (timeLimit === null) return elapsed
  return `${elapsed} of ${formatTimeLimit(timeLimit)}`
}

export function queryMetricsText(metrics: OperationMetrics, timeLimit: number | null): string {
  if (!metrics) return ''
  const parts: string[] = []
  if (metrics.rows) parts.push(rowsText(metrics.rows))
  if (metrics.elapsedMs !== null) parts.push(elapsedText(metrics.elapsedMs, timeLimit))
  return parts.join(METRICS_SEPARATOR)
}

function unquotedIdentifierPart(quote: string): string {
  return quote === ESCAPED_BACKTICK ? BACKTICK : ''
}

export function plainTarget(target: string): string {
  return target.replace(IDENTIFIER_QUOTES, unquotedIdentifierPart)
}
