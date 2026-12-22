import type { AssistantEvent, ChatSnapshot, SessionSnapshot } from '../../../lib/ai-commands'
import type { ChatOutcome } from '../../../stores/ai-store/sessions'
import { makeChatSnapshot, makeSessionSnapshot } from '../../helpers/ai-test-utils'

export const DIFF_TRIGGER_RANGE = {
  startLineNumber: 1,
  startColumn: 1,
  endLineNumber: 1,
  endColumn: 20,
}

export const SQL_ANSWER_CHAT: ChatSnapshot = makeChatSnapshot({
  chat: 'chat-sql',
  title: 'Check users',
  transcript: {
    exchanges: [
      {
        question: 'Improve this query',
        turns: [
          {
            kind: 'assistantText',
            text: 'Try this:\n\n```sql\nSELECT id FROM users WHERE active = 1;\n```',
          },
        ],
      },
    ],
  },
})

export const PANEL_SESSION_SNAPSHOT: SessionSnapshot = makeSessionSnapshot({
  session: 'session-conn-1',
  info: { connectionId: 'conn-1', profileId: 'prof-1', label: 'Commerce' },
  chats: [SQL_ANSWER_CHAT],
})

export const SETUP_REQUIRED_OUTCOME: ChatOutcome = {
  outcome: 'setupRequired',
  roundLimit: 25,
  error: 'Model lacks native tool calling',
  question: 'Retry question',
  skill: 'check-naming',
}

const LIMIT_OUTCOME: ChatOutcome = {
  outcome: 'roundLimit',
  roundLimit: 12,
  error: null,
  question: 'Find the cause of the failed deliveries.',
  skill: null,
}
export const CONTINUABLE_ANSWERS = [
  {
    outcome: LIMIT_OUTCOME,
    banner: 'The assistant used all 12 steps before it could finish.',
    actions: ['AI settings', 'Continue'],
  },
  {
    outcome: { ...LIMIT_OUTCOME, outcome: 'outputLimit' },
    banner: 'The answer was cut off.',
    actions: ['Continue'],
  },
] satisfies { outcome: ChatOutcome; banner: string; actions: string[] }[]
export const CONTINUED_TURN = 'turn-continued'
export const CONTINUED_QUESTION = 'Continue from where you stopped.'
export const CONTINUED_REQUEST = {
  session: PANEL_SESSION_SNAPSHOT.session,
  chat: SQL_ANSWER_CHAT.chat,
  question: CONTINUED_QUESTION,
  attachment: null,
  skill: null,
}
export const CONTINUED_SNAPSHOT: SessionSnapshot = {
  ...PANEL_SESSION_SNAPSHOT,
  chats: [{ ...SQL_ANSWER_CHAT, activeTurn: CONTINUED_TURN }],
}
export const CONTINUED_EVENT: AssistantEvent = {
  sequence: CONTINUED_SNAPSHOT.lastSequence + 1,
  session: PANEL_SESSION_SNAPSHOT.session,
  chat: SQL_ANSWER_CHAT.chat,
  turn: CONTINUED_TURN,
  payload: { kind: 'turnStarted', question: CONTINUED_QUESTION },
}
