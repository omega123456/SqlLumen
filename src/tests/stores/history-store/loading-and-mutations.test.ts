import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ipc } from '../../ipc-mock'
import { silenceConsole } from '../../helpers/console-test-utils'
import { useHistoryStore } from '../../../stores/history-store'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import {
  LIST_HISTORY_COMMAND,
  EMPTY_CONNECTION_ID,
  SINCE_CUTOFF,
  HISTORY_PAGE_SIZE,
  HISTORY_TOTAL_COUNT,
  SECOND_PAGE,
  PAGE_ID_MULTIPLIER,
  makeEntry,
  makePageEntries,
  setUpHistoryStoreTest,
} from './test-helpers'
import type { ListHistoryRequest } from './test-helpers'

beforeEach(() => {
  setUpHistoryStoreTest()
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
