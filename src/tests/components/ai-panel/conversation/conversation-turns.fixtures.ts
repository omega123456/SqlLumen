import type { ReviewEntry, TimelineEntry } from '../../../../components/ai-panel/chat-timeline'
import {
  conversationTurns,
  type WorkRow,
} from '../../../../components/ai-panel/conversation/conversation-turns'
import type { EvidenceItem } from '../../../../components/ai-panel/tool-evidence-model'
import type { ChatOutcome } from '../../../../stores/ai-store/sessions'
import { makeApprovalSnapshot } from '../../../helpers/ai-test-utils'

function call(callId: string, round: number): Extract<TimelineEntry, { kind: 'evidence' }> {
  const item: EvidenceItem = {
    callId: callId,
    tool: 'inspect_table',
    label: null,
    target: null,
    input: { database: 'shop', table: callId },
    state: 'completed',
    message: null,
    result: null,
  }
  return { kind: 'evidence', key: callId, round: round, item: item }
}

interface SpokenText {
  round: number
  role: 'prologue' | 'answer'
  text?: string
  thinking?: string
}

function spoken({ round, role, text = '', thinking = '' }: SpokenText): TimelineEntry {
  return {
    kind: 'assistant',
    key: `${role}-${round}`,
    round: round,
    role: role,
    text: text,
    thinking: thinking,
    streaming: false,
  }
}

export const ORDERED_ENTRIES: TimelineEntry[] = [
  { kind: 'user', key: 'question', text: 'First question' },
  { kind: 'recalledMemories', key: 'memories', memories: [] },
  spoken({ round: 1, role: 'prologue', thinking: 'Check the ', text: 'Looking.' }),
  spoken({ round: 1, role: 'prologue', thinking: 'orders.', text: '\n' }),
  call('orders', 1),
  { kind: 'notice', key: 'notice', round: 1, text: 'Repeat skipped' },
  call('late', 1),
  call('customers', 2),
  spoken({ round: 3, role: 'answer', thinking: ' \n', text: 'First part. ' }),
  spoken({ round: 3, role: 'answer', text: 'Second part.' }),
  call('saved', 4),
  { kind: 'instructionsUpdate', key: 'instructions', scopes: [] },
  { kind: 'user', key: 'next', text: 'Next question' },
  {
    kind: 'compaction',
    key: 'compaction',
    record: { mode: 'summarised', reason: 'budget', messagesBefore: 4, messagesAfter: 1 },
    summary: null,
  },
]

export const ORDERED_ROW_KEYS = [
  'memories-0',
  'thought-0',
  'note-0',
  'orders',
  'late',
  'notice-0',
  'customers',
]

export const LATE_ROWS = ['saved']

export const ANSWER_AFTER_NOTICE: TimelineEntry[] = [
  { kind: 'user', key: 'question', text: 'Count orders' },
  spoken({ round: 1, role: 'answer', text: 'Draft answer' }),
  { kind: 'notice', key: 'notice', round: 1, text: 'Check the totals' },
  spoken({ round: 2, role: 'answer', text: 'Final answer' }),
]

const PENDING_REVIEW: ReviewEntry = {
  kind: 'review',
  key: 'review-call-1',
  approval: makeApprovalSnapshot(),
  operation: null,
  finished: null,
  stateSince: null,
}

export const REVIEW_WITHOUT_CALL: TimelineEntry[] = [PENDING_REVIEW]

export const SAVED_TURNS = conversationTurns([
  { kind: 'user', key: 'question', text: 'Same question' },
  spoken({ round: 1, role: 'answer', text: 'An answer' }),
])

export const SKILL_TURNS = conversationTurns([
  { kind: 'user', key: 'question', text: '', skill: 'check-naming' },
])

export const FAILED_OUTCOME: ChatOutcome = {
  outcome: 'failed',
  roundLimit: 25,
  error: 'Connection refused',
  question: 'Same question',
  skill: null,
}

export const STOPPED_OUTCOME: ChatOutcome = { ...FAILED_OUTCOME, outcome: 'stopped', error: null }

export const SKILL_OUTCOME: ChatOutcome = {
  ...STOPPED_OUTCOME,
  question: 'Use the /check-naming skill.',
}

const LONG_RUN_LENGTH = 10

function callRow(index: number): WorkRow {
  const { item, round } = call(`table-${index}`, index)
  return { kind: 'call', key: item.callId, round: round, item: item, review: null }
}

export const LONG_RUN_ROWS: WorkRow[] = Array.from({ length: LONG_RUN_LENGTH }, (_, index) =>
  callRow(index)
)

export const LONG_RUN_WITH_PENDING_READ: WorkRow[] = LONG_RUN_ROWS.map((row, index) => {
  if (row.kind !== 'call') return row
  return index === 1 ? { ...row, review: PENDING_REVIEW } : row
})
