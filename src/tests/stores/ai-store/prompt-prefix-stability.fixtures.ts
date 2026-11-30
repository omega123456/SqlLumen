import { TEST_CONNECTION_ID } from '../../helpers/test-constants'

export const ACTIVE_USERS_MEMORY = {
  id: 7,
  connectionId: TEST_CONNECTION_ID,
  content: 'Prefer active users only',
  createdAt: 1000,
  source: 'manual',
}

export const NOVEL_CUSTOMER_DATA_MEMORIES = [
  {
    id: 99,
    connectionId: TEST_CONNECTION_ID,
    content: 'The users table stores customer data',
    createdAt: 1000,
    source: 'manual',
  },
]

export const ACTIVE_USERS_ATTACHED_CONTEXT = {
  sql: 'SELECT id, name FROM users WHERE active = 1',
  range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 38 },
}
