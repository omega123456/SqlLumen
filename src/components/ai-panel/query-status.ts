import type { OperationMetrics, OperationTerminal, RowCount } from '../../lib/ai-commands'
import { formatShortSeconds, formatTimeLimit } from '../../lib/elapsed-time'
import type { ReviewEntry } from './chat-timeline'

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
const ESCAPED_BACKTICK = '``'
const BACKTICK = '`'
const IDENTIFIER_QUOTES = /``|`/g

function awaitsDecision(review: ReviewEntry): boolean {
  const state = review.operation?.state.state ?? 'awaitingApproval'
  return review.approval !== null && state === 'awaitingApproval'
}

export function queryStatus(review: ReviewEntry): QueryStatus {
  if (review.finished) return TERMINAL_STATUSES[review.finished.terminal.terminal]
  if (awaitsDecision(review)) return 'needs approval'
  return 'running'
}

export function needsApproval(review: ReviewEntry): boolean {
  return queryStatus(review) === 'needs approval'
}

export function rowsText(rows: RowCount): string {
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
