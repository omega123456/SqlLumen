import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ipc } from '../ipc-mock'
import { listHistory, deleteHistoryEntry, clearHistory } from '../../lib/history-commands'
import { TEST_CONNECTION_ID } from '../helpers/test-constants'
import {
  EMPTY_HISTORY_RESPONSE,
  HISTORY_PAGE_SIZE,
  SAMPLE_HISTORY_RESPONSE,
} from './history-commands.fixtures'

beforeEach(() => {
  vi.clearAllMocks()
})

describe('listHistory', () => {
  it('calls invoke with correct parameters', async () => {
    ipc.override('list_history', () => SAMPLE_HISTORY_RESPONSE)

    const result = await listHistory({
      connectionId: TEST_CONNECTION_ID,
      page: 1,
      pageSize: HISTORY_PAGE_SIZE,
    })
    expect(ipc.payloads('list_history')).toEqual([
      { connectionId: TEST_CONNECTION_ID, page: 1, pageSize: HISTORY_PAGE_SIZE },
    ])
    expect(result).toEqual(SAMPLE_HISTORY_RESPONSE)
  })

  it('passes search parameter when provided', async () => {
    ipc.override('list_history', () => EMPTY_HISTORY_RESPONSE)

    await listHistory({
      connectionId: TEST_CONNECTION_ID,
      page: 1,
      pageSize: HISTORY_PAGE_SIZE,
      search: 'SELECT',
    })
    expect(ipc.payloadOf<Record<string, unknown>>('list_history')?.search).toBe('SELECT')
  })

  it('omits search parameter when null', async () => {
    ipc.override('list_history', () => EMPTY_HISTORY_RESPONSE)

    await listHistory({
      connectionId: TEST_CONNECTION_ID,
      page: 1,
      pageSize: HISTORY_PAGE_SIZE,
      search: null,
    })
    const args = ipc.requirePayload<Record<string, unknown>>('list_history')
    expect('search' in args).toBe(false)
  })
})

describe('deleteHistoryEntry', () => {
  it('calls invoke with correct id', async () => {
    ipc.override('delete_history_entry', () => true)

    const result = await deleteHistoryEntry(1)
    expect(ipc.calls('delete_history_entry')).toEqual([{ id: 1 }])
    expect(result).toBe(true)
  })
})

const CLEARED_ENTRY_COUNT = 5

describe('clearHistory', () => {
  it('calls invoke with correct connectionId', async () => {
    ipc.override('clear_history', () => CLEARED_ENTRY_COUNT)

    const result = await clearHistory(TEST_CONNECTION_ID)
    expect(ipc.calls('clear_history')).toEqual([{ connectionId: TEST_CONNECTION_ID }])
    expect(result).toBe(CLEARED_ENTRY_COUNT)
  })
})
