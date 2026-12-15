import type { ChatContext, CompactionRecord, ContextUsage } from '../../../lib/ai-commands'

const DEFAULT_WINDOW: Omit<ContextUsage, 'inputTokens' | 'estimated'> = {
  summaryPointTokens: 28672,
  replyReserveTokens: 4096,
  contextWindowTokens: 32768,
}

function usage(inputTokens: number, estimated: boolean): ContextUsage {
  return { ...DEFAULT_WINDOW, inputTokens: inputTokens, estimated: estimated }
}

function record(mode: CompactionRecord['mode']): CompactionRecord {
  return { mode: mode, reason: 'budget', messagesBefore: 6, messagesAfter: 2 }
}

export const APPROACHING_CONTEXT: ChatContext = {
  usage: usage(24600, false),
  compaction: null,
}

export const ESTIMATED_CONTEXT: ChatContext = {
  usage: usage(13800, true),
  compaction: null,
}

export const FULL_CONTEXT: ChatContext = {
  usage: usage(29100, false),
  compaction: null,
}

export const FAILED_CONTEXT: ChatContext = {
  usage: usage(29100, false),
  compaction: record('failed'),
}

export const SUMMARISED_CONTEXT: ChatContext = {
  usage: usage(9400, false),
  compaction: record('summarised'),
}

export const TRIMMED_CONTEXT: ChatContext = {
  usage: usage(9400, false),
  compaction: record('trimmed'),
}

export const APPROACHING_EXPECTED = {
  name: 'Context window usage, 86% of summary point',
  label: 'Context 86%',
  tooltip: 'Last input: 24,600 of 28,672 tokens before summary',
  panel:
    'Context window86%Last input24,600 tokensSummary starts at28,672 tokens' +
    'Reserved for the replyMaximum reply length, including thinking4,096 tokens' +
    'Window size32,768 tokensReported by the model.' +
    'Close to the summary point. Older messages will be summarised soon.' +
    'Window size is set in AI settings.New chat',
}

export const ESTIMATED_EXPECTED = {
  name: 'Context window usage, ≈48% of summary point (estimated)',
  label: 'Context ≈48%',
  tooltip: 'Last input: ≈13,800 of 28,672 tokens before summary (estimated)',
  panel:
    'Context window≈48%Last input≈13,800 tokensSummary starts at28,672 tokens' +
    'Reserved for the replyMaximum reply length, including thinking4,096 tokens' +
    'Window size32,768 tokensEstimated. The model did not report token counts.' +
    'Window size is set in AI settings.',
}

export const EMPTY_EXPECTED = {
  name: 'Context window usage, no data yet',
  label: 'Context —',
  tooltip: 'Usage appears after the first reply.',
}

export const STATUS_EXPECTED = {
  full: 'Older messages will be summarised before the next reply. Recent messages are kept.',
  fullTooltip: 'Summary runs before the next reply',
  failed: 'This chat could not be shortened to fit the window.',
  summarised: 'Earlier messages in this chat were summarised.',
  trimmed: 'Oldest messages were dropped to fit the window.',
}
