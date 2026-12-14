import type { ChatSnapshot, SessionSnapshot } from '../../../lib/ai-commands'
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
