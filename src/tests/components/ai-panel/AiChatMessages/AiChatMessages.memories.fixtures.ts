import type { ChatSnapshot, RecalledMemory } from '../../../../lib/ai-commands'
import type { LiveTurn } from '../../../../stores/ai-store/sessions'
import { COMMITTED_CHAT } from './AiChatMessages.fixtures'

const RECALLED_AT = 1_745_107_200

const COMMITTED_MEMORIES: RecalledMemory[] = [
  {
    id: 4,
    scope: 'connection',
    memoryType: 'domain',
    summary: 'Valid bookings rule',
    content: 'Exclude status IN (cancelled, test)',
    updatedAt: RECALLED_AT,
  },
  {
    id: 9,
    scope: 'global',
    memoryType: 'preference',
    summary: 'Use UTC',
    content: 'Use UTC',
    updatedAt: RECALLED_AT,
  },
]

export const RECALLED_CHAT: ChatSnapshot = {
  ...COMMITTED_CHAT,
  transcript: {
    exchanges: [
      {
        ...COMMITTED_CHAT.transcript.exchanges[0],
        recalledMemories: { callId: 'recall-1', content: '[]', memories: COMMITTED_MEMORIES },
      },
    ],
  },
}

export const LIVE_RECALL_TURN: LiveTurn = {
  turnId: 'turn-live-recall',
  startedSequence: 1,
  question: 'Follow up?',
  recalledMemories: [
    {
      id: 12,
      scope: 'group',
      memoryType: 'gotcha',
      summary: 'Clock skew note',
      content: 'Clock skew note',
      updatedAt: RECALLED_AT,
    },
  ],
  phase: 'investigating',
  entries: [],
}

export const COMMITTED_RECALL_DETAILS =
  'Valid bookings rule' +
  'Exclude status IN (cancelled, test)' +
  'Domain · #4' +
  'Use UTC' +
  'Preference · #9'
