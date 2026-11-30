import { TEST_CONNECTION_ID } from '../../helpers/test-constants'

export const EMAIL_COLUMN_MEMORIES = [
  {
    id: 1,
    connectionId: TEST_CONNECTION_ID,
    content: 'Users table has email column',
    createdAt: 1000,
    source: 'manual',
  },
]

export const TWO_USER_NOTES_MEMORIES = [
  {
    id: 1,
    connectionId: TEST_CONNECTION_ID,
    content: 'The users table stores customer data',
    createdAt: 1000,
    source: 'manual',
  },
  {
    id: 2,
    connectionId: TEST_CONNECTION_ID,
    content: 'Orders use soft deletes',
    createdAt: 2000,
    source: 'manual',
  },
]

export const USERS_NOTE_MEMORIES = [
  {
    id: 1,
    connectionId: TEST_CONNECTION_ID,
    content: 'Note about users',
    createdAt: 1000,
    source: 'manual',
  },
]

export const IMPORTANT_NOTE_MEMORIES = [
  {
    id: 1,
    connectionId: TEST_CONNECTION_ID,
    content: 'Important note',
    createdAt: 1000,
    source: 'manual',
  },
]

export const CRM_CUSTOMERS_MEMORIES = [
  {
    id: 1,
    connectionId: TEST_CONNECTION_ID,
    content: 'Customers are in the crm database',
    createdAt: 1000,
    source: 'manual',
  },
]
