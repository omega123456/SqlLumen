import type { CompactionRecord } from '../../../../lib/ai-commands'
import { makeChatSnapshot } from '../../../helpers/ai-test-utils'
import { ANSWER_TEXT, MIXED_READS } from './AiChatMessages.fixtures'

const OLDER_SUMMARY_RECORD: CompactionRecord = {
  mode: 'summarised',
  reason: 'budget',
  messagesBefore: 4,
  messagesAfter: 1,
}

export const OVERFLOW_SUMMARY_RECORD: CompactionRecord = {
  mode: 'summarised',
  reason: 'providerOverflow',
  messagesBefore: 6,
  messagesAfter: 2,
}

const TRIMMED_RECORD: CompactionRecord = {
  mode: 'trimmed',
  reason: 'budget',
  messagesBefore: 5,
  messagesAfter: 3,
}

export const COMPACTED_CHAT = makeChatSnapshot({
  summary: 'Earlier deliveries discussion',
  transcript: {
    exchanges: [
      {
        question: 'Explain the filter',
        turns: [{ kind: 'assistantText', text: 'It excludes pending deliveries.' }],
        readSummary: { successful: 0, limited: 0, unsuccessful: 0 },
        compaction: OLDER_SUMMARY_RECORD,
      },
      {
        question: 'Count failures',
        turns: [{ kind: 'assistantText', text: 'Neither request returned data.' }],
        readSummary: { successful: 0, limited: 0, unsuccessful: 2 },
      },
      {
        question: 'Check the total',
        turns: [{ kind: 'assistantText', text: ANSWER_TEXT }],
        readSummary: MIXED_READS,
        compaction: OVERFLOW_SUMMARY_RECORD,
      },
      {
        question: 'List the reasons',
        turns: [{ kind: 'assistantText', text: 'Only the first page is available.' }],
        readSummary: { successful: 1, limited: 1, unsuccessful: 0 },
        compaction: TRIMMED_RECORD,
      },
    ],
  },
})
export const COMPACTED_LABELS = [
  'No data read',
  '2 queries · 2 unsuccessful',
  '3 queries, 1 limited · 1 unsuccessful',
  '1 query, 1 limited',
]

const OVERFLOW_REASON = 'The model rejected the request as too long.'

export const COMPACTED_MARKERS = [
  'Earlier messages summarised · 4 → 1',
  'Earlier messages summarised · 6 → 2',
  'Shortened without a summary · 5 → 3',
]
export const OPEN_SUMMARY_MARKER = `${COMPACTED_MARKERS[1]}${OVERFLOW_REASON}Earlier deliveries discussion`
export const OPEN_TRIMMED_MARKER =
  `${COMPACTED_MARKERS[2]}` +
  'Older tool results were cut to one line and the oldest exchanges were dropped.'
