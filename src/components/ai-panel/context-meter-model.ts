import type { ChatContext, ContextUsage } from '../../lib/ai-commands'
import { formatCount } from '../../lib/format-row-count'

export const WARNING_FRACTION = 0.8
const FULL_FRACTION = 1
const PERCENT_SCALE = 100
const NO_VALUE = '—'
const APPROXIMATE_MARK = '≈'
const ESTIMATED_SUFFIX = ' (estimated)'
const NO_USAGE_LINE = 'Usage appears after the first reply.'
const FAILED_LINE = 'This chat could not be shortened to fit the window.'
const AT_SUMMARY_POINT_LINE = 'Summary runs before the next reply'
const AT_SUMMARY_POINT_STATUS =
  'Older messages will be summarised before the next reply. Recent messages are kept.'
const APPROACHING_STATUS = 'Close to the summary point. Older messages will be summarised soon.'
const SUMMARISED_STATUS = 'Earlier messages in this chat were summarised.'
const TRIMMED_STATUS = 'Oldest messages were dropped to fit the window.'
const REPORTED_SOURCE = 'Reported by the model.'
const ESTIMATED_SOURCE = 'Estimated. The model did not report token counts.'

export type MeterTone = 'quiet' | 'warning' | 'error'

export interface MeterReading {
  usage: ContextUsage | null
  fraction: number | null
  failed: boolean
  tone: MeterTone
}

function usageFraction(usage: ContextUsage): number {
  return usage.inputTokens / usage.summaryPointTokens
}

function fractionOf(usage: ContextUsage | null): number | null {
  if (!usage) return null
  return usageFraction(usage)
}

function isApproaching(fraction: number | null): boolean {
  if (fraction === null) return false
  return fraction >= WARNING_FRACTION
}

function isAtSummaryPoint(fraction: number | null): boolean {
  if (fraction === null) return false
  return fraction >= FULL_FRACTION
}

function toneOf(failed: boolean, fraction: number | null): MeterTone {
  if (failed) return 'error'
  if (isApproaching(fraction)) return 'warning'
  return 'quiet'
}

export function readMeter(context: ChatContext): MeterReading {
  const fraction = fractionOf(context.usage)
  const failed = context.compaction?.mode === 'failed'
  return {
    usage: context.usage,
    fraction: fraction,
    failed: failed,
    tone: toneOf(failed, fraction),
  }
}

function approximateMark(usage: ContextUsage): string {
  return usage.estimated ? APPROXIMATE_MARK : ''
}

export function percentLabel(reading: MeterReading): string {
  const usage = reading.usage
  if (!usage) return NO_VALUE
  const shownFraction = Math.min(usageFraction(usage), FULL_FRACTION)
  return `${approximateMark(usage)}${Math.round(shownFraction * PERCENT_SCALE)}%`
}

export function tokenLabel(tokens: number): string {
  return `${formatCount(tokens)} tokens`
}

export function lastInputLabel(reading: MeterReading): string {
  if (!reading.usage) return NO_VALUE
  return `${approximateMark(reading.usage)}${tokenLabel(reading.usage.inputTokens)}`
}

export function accessibleName(reading: MeterReading): string {
  if (!reading.usage) return 'Context window usage, no data yet'
  const suffix = reading.usage.estimated ? ESTIMATED_SUFFIX : ''
  return `Context window usage, ${percentLabel(reading)} of summary point${suffix}`
}

export function tooltipLine(reading: MeterReading): string {
  if (!reading.usage) return NO_USAGE_LINE
  if (reading.failed) return FAILED_LINE
  if (isAtSummaryPoint(reading.fraction)) return AT_SUMMARY_POINT_LINE
  const used = `${approximateMark(reading.usage)}${formatCount(reading.usage.inputTokens)}`
  const summaryPoint = formatCount(reading.usage.summaryPointTokens)
  const suffix = reading.usage.estimated ? ESTIMATED_SUFFIX : ''
  return `Last input: ${used} of ${summaryPoint} tokens before summary${suffix}`
}

export function sourceLine(reading: MeterReading): string {
  if (!reading.usage) return NO_USAGE_LINE
  return reading.usage.estimated ? ESTIMATED_SOURCE : REPORTED_SOURCE
}

export function statusLine(reading: MeterReading, context: ChatContext): string | null {
  if (reading.failed) return FAILED_LINE
  if (isAtSummaryPoint(reading.fraction)) return AT_SUMMARY_POINT_STATUS
  if (isApproaching(reading.fraction)) return APPROACHING_STATUS
  const mode = context.compaction?.mode
  if (mode === 'summarised') return SUMMARISED_STATUS
  if (mode === 'trimmed') return TRIMMED_STATUS
  return null
}

export function suggestsNewChat(reading: MeterReading): boolean {
  return reading.failed || isApproaching(reading.fraction)
}
