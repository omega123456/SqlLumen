import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ipc } from '../ipc-mock'
import { silenceConsole } from '../helpers/console-test-utils'
import { HISTORY_SEARCH_DEBOUNCE_MS, useHistoryStore } from '../../stores/history-store'
import type { HistoryEntry } from '../../types/schema'
import { TEST_CONNECTION_ID } from '../helpers/test-constants'

const LIST_HISTORY_COMMAND = 'list_history'
const SECOND_CONNECTION_ID = 'conn-2'
const EMPTY_CONNECTION_ID = 'conn-empty'
const SINCE_CUTOFF = '2025-05-01T00:00:00.000Z'
const HISTORY_PAGE_SIZE = 50
const HISTORY_TOTAL_COUNT = 500
const SECOND_PAGE = 2
const ENTRY_DURATION_MS = 10
const PAGE_ID_MULTIPLIER = 1_000
const NEWER_ENTRY_ID = 2
const DOUBLE_DEBOUNCE_MULTIPLIER = 2

interface ListHistoryRequest {
  connectionId: string
  page?: number
  pageSize?: number
  search?: string
  since?: string | null
}

function makeEntry(id: number, connectionId: string): HistoryEntry {
  return {
    id: id,
    connectionId: connectionId,
    databaseName: 'db1',
    sqlText: `SELECT ${id}`,
    timestamp: '2025-01-01T00:00:00Z',
    durationMs: ENTRY_DURATION_MS,
    rowCount: 1,
    affectedRows: 0,
    success: true,
    errorMessage: null,
  }
}

function makePageEntries(page: number, connectionId: string, pageSize = HISTORY_PAGE_SIZE) {
  const startId = (page - 1) * pageSize + 1
  return Array.from({ length: pageSize }, (_, index) => makeEntry(startId + index, connectionId))
}

beforeEach(() => {
  useHistoryStore.setState(useHistoryStore.getInitialState(), true)
  vi.clearAllMocks()
  ipc.overridePayload<ListHistoryRequest>(LIST_HISTORY_COMMAND, (request) => {
    const page = request.page ?? 1
    const pageSize = request.pageSize ?? HISTORY_PAGE_SIZE
    return {
      entries: makePageEntries(page, request.connectionId, pageSize),
      total: HISTORY_TOTAL_COUNT,
      page: page,
      pageSize: pageSize,
    }
  })
})

describe('useHistoryStore', () => {
  describe('loadHistory', () => {
    it('loads the first page (replace) for a connection', async () => {
      await useHistoryStore.getState().loadHistory(TEST_CONNECTION_ID)

      const state = useHistoryStore.getState()
      expect(state.entriesByConnection[TEST_CONNECTION_ID]).toEqual(
        makePageEntries(1, TEST_CONNECTION_ID)
      )
      expect(state.totalByConnection[TEST_CONNECTION_ID]).toBe(HISTORY_TOTAL_COUNT)
      expect(state.pageByConnection[TEST_CONNECTION_ID]).toBe(1)
      expect(state.isLoadingByConnection[TEST_CONNECTION_ID]).toBe(false)
    })

    it('forwards the time-range cutoff to the backend and stores it', async () => {
      let receivedSince: unknown
      ipc.overridePayload<ListHistoryRequest>(LIST_HISTORY_COMMAND, (request) => {
        receivedSince = request.since
        return {
          entries: [makeEntry(1, request.connectionId)],
          total: 1,
          page: 1,
          pageSize: HISTORY_PAGE_SIZE,
        }
      })

      await useHistoryStore.getState().loadHistory(TEST_CONNECTION_ID, { since: SINCE_CUTOFF })

      expect(receivedSince).toBe(SINCE_CUTOFF)
      expect(useHistoryStore.getState().sinceByConnection[TEST_CONNECTION_ID]).toBe(SINCE_CUTOFF)
    })

    it('replacing reset the accumulated list back to a single page', async () => {
      await useHistoryStore.getState().loadHistory(TEST_CONNECTION_ID)
      await useHistoryStore.getState().loadMore(TEST_CONNECTION_ID)
      expect(useHistoryStore.getState().entriesByConnection[TEST_CONNECTION_ID]).toEqual([
        ...makePageEntries(1, TEST_CONNECTION_ID),
        ...makePageEntries(SECOND_PAGE, TEST_CONNECTION_ID),
      ])

      await useHistoryStore.getState().loadHistory(TEST_CONNECTION_ID, { page: 1 })
      expect(useHistoryStore.getState().entriesByConnection[TEST_CONNECTION_ID]).toEqual(
        makePageEntries(1, TEST_CONNECTION_ID)
      )
      expect(useHistoryStore.getState().pageByConnection[TEST_CONNECTION_ID]).toBe(1)
    })

    it('handles load errors gracefully', async () => {
      const consoleSpy = silenceConsole('error')
      ipc.override(LIST_HISTORY_COMMAND, () => {
        throw new Error('IPC failure')
      })

      await useHistoryStore.getState().loadHistory(TEST_CONNECTION_ID)

      const state = useHistoryStore.getState()
      expect(state.isLoadingByConnection[TEST_CONNECTION_ID]).toBe(false)
      expect(state.errorByConnection[TEST_CONNECTION_ID]).toBe('IPC failure')
      expect(consoleSpy).not.toHaveBeenCalled()
    })
  })

  describe('loadMore', () => {
    it('appends the next page and preserves the stored time range', async () => {
      const seenSince: unknown[] = []
      ipc.overridePayload<ListHistoryRequest>(LIST_HISTORY_COMMAND, (request) => {
        seenSince.push(request.since)
        const page = request.page ?? 1
        return {
          entries: [makeEntry(page * PAGE_ID_MULTIPLIER, request.connectionId)],
          total: HISTORY_TOTAL_COUNT,
          page: page,
          pageSize: HISTORY_PAGE_SIZE,
        }
      })

      await useHistoryStore.getState().loadHistory(TEST_CONNECTION_ID, { since: SINCE_CUTOFF })
      await useHistoryStore.getState().loadMore(TEST_CONNECTION_ID)

      const state = useHistoryStore.getState()
      expect(state.entriesByConnection[TEST_CONNECTION_ID]).toEqual([
        makeEntry(PAGE_ID_MULTIPLIER, TEST_CONNECTION_ID),
        makeEntry(SECOND_PAGE * PAGE_ID_MULTIPLIER, TEST_CONNECTION_ID),
      ])
      expect(state.pageByConnection[TEST_CONNECTION_ID]).toBe(SECOND_PAGE)
      expect(state.isLoadingMoreByConnection[TEST_CONNECTION_ID]).toBe(false)
      expect(seenSince).toEqual([SINCE_CUTOFF, SINCE_CUTOFF])
    })

    it('keeps existing rows visible when the append request fails', async () => {
      silenceConsole('error')
      await useHistoryStore.getState().loadHistory(TEST_CONNECTION_ID)
      const initialPage = makePageEntries(1, TEST_CONNECTION_ID)
      expect(useHistoryStore.getState().entriesByConnection[TEST_CONNECTION_ID]).toEqual(
        initialPage
      )

      ipc.override(LIST_HISTORY_COMMAND, () => {
        throw new Error('append failure')
      })
      await useHistoryStore.getState().loadMore(TEST_CONNECTION_ID)

      const state = useHistoryStore.getState()
      expect(state.entriesByConnection[TEST_CONNECTION_ID]).toEqual(initialPage)
      expect(state.errorByConnection[TEST_CONNECTION_ID]).toBeFalsy()
      expect(state.isLoadingMoreByConnection[TEST_CONNECTION_ID]).toBe(false)
    })
  })

  describe('deleteEntry', () => {
    it('deletes and refreshes the list', async () => {
      await useHistoryStore.getState().loadHistory(TEST_CONNECTION_ID)
      const firstPage = makePageEntries(1, TEST_CONNECTION_ID)
      expect(useHistoryStore.getState().entriesByConnection[TEST_CONNECTION_ID]).toEqual(firstPage)

      await useHistoryStore.getState().deleteEntry(TEST_CONNECTION_ID, 1)

      expect(useHistoryStore.getState().entriesByConnection[TEST_CONNECTION_ID]).toEqual(firstPage)
    })

    it('handles delete errors with toast', async () => {
      const consoleSpy = silenceConsole('error')
      ipc.override('delete_history_entry', () => {
        throw new Error('Delete failed')
      })

      await useHistoryStore.getState().deleteEntry(TEST_CONNECTION_ID, 1)
      expect(consoleSpy).not.toHaveBeenCalled()
    })
  })

  describe('clearAll', () => {
    it('clears all entries and resets state for connection', async () => {
      await useHistoryStore.getState().loadHistory(TEST_CONNECTION_ID)
      await useHistoryStore.getState().clearAll(TEST_CONNECTION_ID)

      const state = useHistoryStore.getState()
      expect(state.entriesByConnection[TEST_CONNECTION_ID]).toEqual([])
      expect(state.totalByConnection[TEST_CONNECTION_ID]).toBe(0)
      expect(state.pageByConnection[TEST_CONNECTION_ID]).toBe(1)
    })

    it('handles clear errors with toast', async () => {
      const consoleSpy = silenceConsole('error')
      ipc.override('clear_history', () => {
        throw new Error('Clear failed')
      })

      await useHistoryStore.getState().clearAll(TEST_CONNECTION_ID)
      expect(consoleSpy).not.toHaveBeenCalled()
    })
  })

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

  describe('setPage', () => {
    it('updates page and triggers load', async () => {
      useHistoryStore.getState().setPage(TEST_CONNECTION_ID, SECOND_PAGE)

      await vi.waitFor(() => {
        expect(useHistoryStore.getState().pageByConnection[TEST_CONNECTION_ID]).toBe(SECOND_PAGE)
      })
    })
  })

  describe('reset', () => {
    it('resets to initial state', async () => {
      await useHistoryStore.getState().loadHistory(TEST_CONNECTION_ID)
      useHistoryStore.getState().reset()

      const state = useHistoryStore.getState()
      expect(state.entriesByConnection).toEqual({})
      expect(state.pageByConnection).toEqual({})
      expect(state.sinceByConnection).toEqual({})
    })
  })

  describe('notifyNewQuery', () => {
    it('triggers refresh when history has been loaded with entries', async () => {
      await useHistoryStore.getState().loadHistory(TEST_CONNECTION_ID)
      const firstPage = makePageEntries(1, TEST_CONNECTION_ID)
      expect(useHistoryStore.getState().entriesByConnection[TEST_CONNECTION_ID]).toEqual(firstPage)

      useHistoryStore.getState().notifyNewQuery(TEST_CONNECTION_ID)

      await vi.waitFor(() => {
        expect(useHistoryStore.getState().pageByConnection[TEST_CONNECTION_ID]).toBe(1)
        expect(useHistoryStore.getState().entriesByConnection[TEST_CONNECTION_ID]).toEqual(
          firstPage
        )
      })
    })

    it('collapses any load-more window back to the first page', async () => {
      await useHistoryStore.getState().loadHistory(TEST_CONNECTION_ID)
      await useHistoryStore.getState().loadMore(TEST_CONNECTION_ID)
      expect(useHistoryStore.getState().pageByConnection[TEST_CONNECTION_ID]).toBe(SECOND_PAGE)

      useHistoryStore.getState().notifyNewQuery(TEST_CONNECTION_ID)

      await vi.waitFor(() => {
        expect(useHistoryStore.getState().pageByConnection[TEST_CONNECTION_ID]).toBe(1)
        expect(useHistoryStore.getState().entriesByConnection[TEST_CONNECTION_ID]).toEqual(
          makePageEntries(1, TEST_CONNECTION_ID)
        )
      })
    })

    it('triggers refresh when history has been loaded but is empty', async () => {
      useHistoryStore.setState({
        entriesByConnection: { [EMPTY_CONNECTION_ID]: [] },
        totalByConnection: { [EMPTY_CONNECTION_ID]: 0 },
        pageByConnection: { [EMPTY_CONNECTION_ID]: 1 },
      })

      useHistoryStore.getState().notifyNewQuery(EMPTY_CONNECTION_ID)

      await vi.waitFor(() => {
        expect(useHistoryStore.getState().entriesByConnection[EMPTY_CONNECTION_ID]).toEqual(
          makePageEntries(1, EMPTY_CONNECTION_ID)
        )
      })
    })

    it('does NOT trigger refresh when history was never loaded for connection', () => {
      const loadSpy = vi.spyOn(useHistoryStore.getState(), 'loadHistory')

      useHistoryStore.getState().notifyNewQuery('never-loaded')

      expect(loadSpy).not.toHaveBeenCalled()
      loadSpy.mockRestore()
    })
  })
})
