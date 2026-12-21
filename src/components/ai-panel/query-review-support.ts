import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { secondsToMilliseconds } from 'date-fns'
import type {
  ApprovalSnapshot,
  BoundValueDisplay,
  OperationDetails,
  OperationSnapshot,
  OperationTerminal,
} from '../../lib/ai-commands'
import { logFrontendError } from '../../lib/app-log-commands'
import { formatTimeLimit } from '../../lib/elapsed-time'
import { SQL_HIGHLIGHT_CLASS_NAMES } from '../../lib/sql-highlight-class-names'
import { SqlSyntaxHighlighter } from '../../lib/sql-syntax-highlighter'

const CLOCK_TICK_MS = secondsToMilliseconds(1)

export function approveOnceLabel(approval: ApprovalSnapshot): string {
  const extension = approval.request.extension
  if (!extension) return 'Approve once'
  return `Allow ${formatTimeLimit(extension.requestedSeconds)} once`
}

export function useClockNow(ticking: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!ticking) return
    const timer = window.setInterval(() => setNow(Date.now()), CLOCK_TICK_MS)
    return () => window.clearInterval(timer)
  }, [ticking])
  return now
}

export function useHighlightedSql(statement: string): ReactNode {
  return useMemo(
    () => SqlSyntaxHighlighter.highlightSql(statement, SQL_HIGHLIGHT_CLASS_NAMES),
    [statement]
  )
}

export async function copyStatement(statement: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(statement)
  } catch (error) {
    logFrontendError('[assistant] Copying the reviewed SQL failed:', error)
  }
}

export interface ReviewSource {
  approval: ApprovalSnapshot | null
  operation: OperationSnapshot | null
}

export function statementOf({ approval, operation }: ReviewSource): string {
  return approval?.request.statement ?? operation?.details.statement ?? ''
}

export function boundValuesOf({ approval, operation }: ReviewSource): BoundValueDisplay[] {
  return approval?.request.boundValues ?? operation?.details.boundValues ?? []
}

export function targetOf({ approval, operation }: ReviewSource): string {
  return approval?.request.target ?? operation?.details.target ?? operation?.details.label ?? ''
}

export const LABEL_SEPARATOR = ' · '

const TERMINAL_LABELS: Record<OperationTerminal['terminal'], string> = {
  completed: 'Completed',
  failed: 'Failed',
  timedOut: 'Timed out',
  rejected: 'Rejected · nothing was sent to the database',
  cancelled: 'Cancelled',
  stopped: 'Stopped',
  invalidated: 'Not run',
  abandoned: 'Ended without a result',
}

export function terminalLabel(terminal: OperationTerminal, details: OperationDetails): string {
  const timeLimit = details.timeLimitSeconds ?? null
  const timedOutWithLimit = terminal.terminal === 'timedOut' && timeLimit !== null
  if (timedOutWithLimit) return `Timed out after ${formatTimeLimit(timeLimit)}`
  if (terminal.terminal === 'failed')
    return `${TERMINAL_LABELS.failed}${LABEL_SEPARATOR}${terminal.message}`
  if (terminal.terminal === 'invalidated') {
    return `${TERMINAL_LABELS.invalidated}${LABEL_SEPARATOR}${terminal.reason}`
  }
  return TERMINAL_LABELS[terminal.terminal]
}
