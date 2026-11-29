import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ipc } from '../../ipc-mock'
import { HISTORY_SEARCH_DEBOUNCE_MS, useHistoryStore } from '../../../stores/history-store'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import {
  LIST_HISTORY_COMMAND,
  SECOND_CONNECTION_ID,
  HISTORY_PAGE_SIZE,
  NEWER_ENTRY_ID,
  DOUBLE_DEBOUNCE_MULTIPLIER,
  makeEntry,
  setUpHistoryStoreTest,
} from './test-helpers'
import type { ListHistoryRequest } from './test-helpers'

beforeEach(() => {
  setUpHistoryStoreTest()
})

describe('useHistoryStore', () => {
  describe('setSearch', () => {
    afterEach(() => {
      useHistoryStore.getState().reset()
      vi.useRealTimers()
    })

    it('updates search, resets to first page, and triggers load', async () => {
      useHistoryStore.getState().setSearch(TEST_CONNECTION_ID, 'SELECT')

      await vi.waitFor(() => {
        const state = useHistoryStore.getState()
        expect(state.searchByConnection[TEST_CONNECTION_ID]).toBe('SELECT')
        expect(state.pageByConnection[TEST_CONNECTION_ID]).toBe(1)
      })
    })

    it('updates the search value immediately, before any request', () => {
      vi.useFakeTimers()
      useHistoryStore.getState().setSearch(TEST_CONNECTION_ID, 'SEL')

      expect(useHistoryStore.getState().searchByConnection[TEST_CONNECTION_ID]).toBe('SEL')
      expect(ipc.payloads(LIST_HISTORY_COMMAND)).toEqual([])
    })

    it('sends one list_history call with the last value for rapid typing', async () => {
      vi.useFakeTimers()
      const store = useHistoryStore.getState()
      store.setSearch(TEST_CONNECTION_ID, 'S')
      store.setSearch(TEST_CONNECTION_ID, 'SE')
      store.setSearch(TEST_CONNECTION_ID, 'SEL')

      await vi.advanceTimersByTimeAsync(HISTORY_SEARCH_DEBOUNCE_MS - 1)
      expect(ipc.payloads(LIST_HISTORY_COMMAND)).toEqual([])

      await vi.advanceTimersByTimeAsync(1)
      vi.useRealTimers()
      await vi.waitFor(() => {
        expect(useHistoryStore.getState().isLoadingByConnection[TEST_CONNECTION_ID]).toBe(false)
      })

      expect(ipc.payloads<ListHistoryRequest>(LIST_HISTORY_COMMAND)).toEqual([
        expect.objectContaining({ connectionId: TEST_CONNECTION_ID, page: 1, search: 'SEL' }),
      ])
    })

    it('keeps connections independent', async () => {
      vi.useFakeTimers()
      useHistoryStore.getState().setSearch(TEST_CONNECTION_ID, 'a')
      useHistoryStore.getState().setSearch(SECOND_CONNECTION_ID, 'b')

      await vi.advanceTimersByTimeAsync(HISTORY_SEARCH_DEBOUNCE_MS)
      vi.useRealTimers()
      await vi.waitFor(() => {
        const requests = ipc.payloads<ListHistoryRequest>(LIST_HISTORY_COMMAND).map((call) => ({
          connectionId: call.connectionId,
          search: call.search,
        }))
        expect(requests).toEqual([
          { connectionId: TEST_CONNECTION_ID, search: 'a' },
          { connectionId: SECOND_CONNECTION_ID, search: 'b' },
        ])
      })
    })

    it('ignores a stale response that arrives after a newer one', async () => {
      const resolvers: Record<string, (value: unknown) => void> = {}
      ipc.overridePayload<ListHistoryRequest>(LIST_HISTORY_COMMAND, (request) => {
        const search = request.search ?? ''
        return new Promise((resolve) => {
          resolvers[search] = resolve
        })
      })
      const pageFor = (id: number) => ({
        entries: [makeEntry(id, TEST_CONNECTION_ID)],
        total: 1,
        page: 1,
        pageSize: HISTORY_PAGE_SIZE,
      })

      const older = useHistoryStore
        .getState()
        .loadHistory(TEST_CONNECTION_ID, { page: 1, search: 'old' })
      const newer = useHistoryStore
        .getState()
        .loadHistory(TEST_CONNECTION_ID, { page: 1, search: 'new' })
      await vi.waitFor(() => expect(Object.keys(resolvers).sort()).toEqual(['new', 'old']))

      resolvers.new(pageFor(NEWER_ENTRY_ID))
      await newer
      resolvers.old(pageFor(1))
      await older

      const state = useHistoryStore.getState()
      expect(state.entriesByConnection[TEST_CONNECTION_ID].map((entry) => entry.id)).toEqual([
        NEWER_ENTRY_ID,
      ])
      expect(state.searchByConnection[TEST_CONNECTION_ID]).toBe('new')
      expect(state.isLoadingByConnection[TEST_CONNECTION_ID]).toBe(false)
    })

    it('does not let an in-flight load overwrite a newly typed search', async () => {
      let resolveInitial: (value: unknown) => void = () => {}
      ipc.override(LIST_HISTORY_COMMAND, () => {
        return new Promise((resolve) => {
          resolveInitial = resolve
        })
      })

      const initial = useHistoryStore
        .getState()
        .loadHistory(TEST_CONNECTION_ID, { page: 1, search: '' })
      await vi.waitFor(() =>
        expect(ipc.payloads<ListHistoryRequest>(LIST_HISTORY_COMMAND)).toEqual([
          { connectionId: TEST_CONNECTION_ID, page: 1, pageSize: HISTORY_PAGE_SIZE },
        ])
      )
      useHistoryStore.getState().setSearch(TEST_CONNECTION_ID, 'orders')

      resolveInitial({
        entries: [makeEntry(1, TEST_CONNECTION_ID)],
        total: 1,
        page: 1,
        pageSize: HISTORY_PAGE_SIZE,
      })
      await initial

      expect(useHistoryStore.getState().searchByConnection[TEST_CONNECTION_ID]).toBe('orders')
      expect(useHistoryStore.getState().entriesByConnection[TEST_CONNECTION_ID]).toBeUndefined()
    })

    it('ignores a stale failure', async () => {
      let rejectOlder: (reason: unknown) => void = () => {}
      let call = 0
      ipc.override(LIST_HISTORY_COMMAND, () => {
        call += 1
        if (call === 1) {
          return new Promise((_, reject) => {
            rejectOlder = reject
          })
        }
        return { entries: [], total: 0, page: 1, pageSize: HISTORY_PAGE_SIZE }
      })

      const older = useHistoryStore.getState().loadHistory(TEST_CONNECTION_ID, { page: 1 })
      await useHistoryStore.getState().loadHistory(TEST_CONNECTION_ID, { page: 1 })
      rejectOlder(new Error('boom'))
      await older

      expect(useHistoryStore.getState().errorByConnection[TEST_CONNECTION_ID]).toBeNull()
    })

    it('reset cancels a pending debounced search', async () => {
      vi.useFakeTimers()
      useHistoryStore.getState().setSearch(TEST_CONNECTION_ID, 'SEL')
      useHistoryStore.getState().reset()

      await vi.advanceTimersByTimeAsync(HISTORY_SEARCH_DEBOUNCE_MS * DOUBLE_DEBOUNCE_MULTIPLIER)
      expect(ipc.payloads(LIST_HISTORY_COMMAND)).toEqual([])
    })
  })
})
