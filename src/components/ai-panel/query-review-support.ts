import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { secondsToMilliseconds } from 'date-fns'
import type { ApprovalSnapshot, BoundValueDisplay, OperationSnapshot } from '../../lib/ai-commands'
import { logFrontendError } from '../../lib/app-log-commands'
import { SQL_HIGHLIGHT_CLASS_NAMES } from '../../lib/sql-highlight-class-names'
import { SqlSyntaxHighlighter } from '../../lib/sql-syntax-highlighter'
import {
  AI_READ_TIMEOUT_MAX,
  AI_READ_TIMEOUT_MIN,
  useSettingValue,
} from '../../stores/settings-store'

const DEFAULT_READ_DEADLINE_SECONDS = 60
const READ_TIMEOUT_SETTING_KEY = 'ai.assistant.readTimeoutSeconds'
const CLOCK_TICK_MS = secondsToMilliseconds(1)

function parseDeadlineSeconds(raw: string): number {
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) return DEFAULT_READ_DEADLINE_SECONDS
  const parsed = Number(trimmed)
  return Math.min(AI_READ_TIMEOUT_MAX, Math.max(AI_READ_TIMEOUT_MIN, parsed))
}

export function useReadDeadlineSeconds(): number {
  return parseDeadlineSeconds(useSettingValue(READ_TIMEOUT_SETTING_KEY))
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
