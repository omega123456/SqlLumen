import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ipc, overrideCommandsWithNullDefaults } from '../../ipc-mock'
import { useQueryStore, activeQuerySurfaceRef } from '../../../stores/query-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import { ID_INT_COLUMNS, flat, makeTabState, withRows } from '../../helpers/query-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import { registerQueryStoreSetup, resultWith } from '../../helpers/query-store-fixtures'
import { NEGATIVE_RESULT_INDEX, OUT_OF_RANGE_RESULT_INDEX } from './store.fixtures'
import { QUERY_STORE_MULTI_COMMANDS, setUpMultiResultTest } from './result-test-helpers'

registerQueryStoreSetup()

describe('multi-result actions', () => {
  beforeEach(() => {
    setUpMultiResultTest()
  })

  describe('useQueryStore — setActiveResultIndex', () => {
    function setupMultiResult() {
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: makeTabState({
            content: 'SELECT 1; SELECT 2',
            tabStatus: 'success',
            connectionId: TEST_CONNECTION_ID,
            results: [
              resultWith({
                resultStatus: 'success',
                ...withRows([[1]]),
                view: {
                  slot: { queryId: 'q1', columns: ID_INT_COLUMNS, totalRows: 1 },
                },
              }),
              resultWith({
                resultStatus: 'success',
                ...withRows([['Alice']]),
                view: {
                  slot: {
                    queryId: 'q2',
                    columns: [{ name: 'name', dataType: 'VARCHAR' }],
                    totalRows: 1,
                  },
                },
              }),
            ],
          }),
        },
      })
    }

    it('switches the active result index and ignores out-of-bounds, negative and unknown tabs', () => {
      setupMultiResult()
      const tabBefore = useQueryStore.getState().tabs[TEST_TAB_ID]
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: {
            ...tabBefore,
            results: tabBefore.results.map((result) =>
              resultWith(
                {
                  view: { checked: { ranges: [[0, 1]] } },
                },
                result
              )
            ),
          },
        },
      })

      useQueryStore.getState().setActiveResultIndex(TEST_TAB_ID, 1)
      expect(useQueryStore.getState().tabs[TEST_TAB_ID].activeResultIndex).toBe(1)
      expect(useQueryStore.getState().tabs[TEST_TAB_ID].results[1].view.checked.ranges).toEqual([])

      useQueryStore.getState().setActiveResultIndex(TEST_TAB_ID, OUT_OF_RANGE_RESULT_INDEX)
      useQueryStore.getState().setActiveResultIndex(TEST_TAB_ID, NEGATIVE_RESULT_INDEX)
      useQueryStore.getState().setActiveResultIndex('nonexistent', 0)

      expect(useQueryStore.getState().tabs[TEST_TAB_ID].activeResultIndex).toBe(1)
      expect(useQueryStore.getState().tabs['nonexistent']).toBeUndefined()
    })

    it('flat() returns data for the active result', () => {
      setupMultiResult()
      // Initial: activeResultIndex=0
      expect(flat(TEST_TAB_ID).view.slot.queryId).toBe('q1')

      useQueryStore.getState().setActiveResultIndex(TEST_TAB_ID, 1)
      expect(flat(TEST_TAB_ID).view.slot.queryId).toBe('q2')
      expect(flat(TEST_TAB_ID).view.slot.columns).toEqual([{ name: 'name', dataType: 'VARCHAR' }])
    })

    it('does not touch result residency when switching results on a hidden query tab', () => {
      setupMultiResult()
      resetWorkspaceStore()
      useWorkspaceStore.setState({
        tabsByConnection: {
          [TEST_CONNECTION_ID]: [
            {
              id: TEST_TAB_ID,
              type: 'query-editor',
              label: 'Query 1',
              connectionId: TEST_CONNECTION_ID,
            },
            {
              id: 'tab-2',
              type: 'query-editor',
              label: 'Query 2',
              connectionId: TEST_CONNECTION_ID,
            },
          ],
        },
        activeTabByConnection: {
          [TEST_CONNECTION_ID]: 'tab-2',
        },
      })

      useQueryStore.getState().setActiveResultIndex(TEST_TAB_ID, 1)

      expect(useQueryStore.getState().tabs[TEST_TAB_ID].activeResultIndex).toBe(1)
      expect(ipc.payloads('touch_results')).toEqual([])
    })
  })

  // ---------------------------------------------------------------------------
  // Additional coverage: setActiveResultIndex edge cases
  // ---------------------------------------------------------------------------

  describe('useQueryStore — setActiveResultIndex (deferred analysis & edit discard)', () => {
    function setupMultiResultForAnalysis() {
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: makeTabState({
            content: 'SELECT 1; SELECT name FROM users',
            tabStatus: 'success',
            connectionId: TEST_CONNECTION_ID,
            results: [
              resultWith({
                resultStatus: 'success',
                ...withRows([[1]]),
                isAnalyzed: true,
                lastExecutedSql: 'SELECT 1',
                reExecutable: true,
                view: {
                  slot: { queryId: 'q1', columns: ID_INT_COLUMNS, totalRows: 1 },
                },
              }),
              resultWith({
                resultStatus: 'success',
                ...withRows([['Alice']]),
                isAnalyzed: false,
                lastExecutedSql: 'SELECT name FROM users',
                reExecutable: true,
                view: {
                  slot: {
                    queryId: 'q2',
                    columns: [{ name: 'name', dataType: 'VARCHAR' }],
                    totalRows: 1,
                  },
                },
              }),
            ],
          }),
        },
      })
    }

    it('triggers deferred analysis when switching to an unanalyzed SELECT result', async () => {
      setupMultiResultForAnalysis()
      const analyzeHandler = vi.fn().mockResolvedValue([])
      overrideCommandsWithNullDefaults(QUERY_STORE_MULTI_COMMANDS, {
        analyze_query_for_edit: () => analyzeHandler(),
      })

      useQueryStore.getState().setActiveResultIndex(TEST_TAB_ID, 1)
      const tab = useQueryStore.getState().tabs[TEST_TAB_ID]
      expect(tab.activeResultIndex).toBe(1)

      // Allow the fire-and-forget analysis to settle
      await vi.waitFor(() => {
        expect(analyzeHandler).toHaveBeenCalled()
      })
    })

    it('ignores deferred analysis errors when the switched result was replaced before failure resolves', async () => {
      setupMultiResultForAnalysis()

      overrideCommandsWithNullDefaults(QUERY_STORE_MULTI_COMMANDS, {
        analyze_query_for_edit: () => {
          useQueryStore.setState((prev) => {
            const tab = prev.tabs[TEST_TAB_ID]
            if (!tab) return prev
            const nextResults = [...tab.results]
            nextResults[1] = resultWith(
              {
                view: { slot: { queryId: 'q2-newer' } },
              },
              nextResults[1]
            )
            return {
              tabs: {
                ...prev.tabs,
                [TEST_TAB_ID]: { ...tab, results: nextResults },
              },
            }
          })
          throw new Error('analysis exploded')
        },
      })

      useQueryStore.getState().setActiveResultIndex(TEST_TAB_ID, 1)

      await Promise.resolve()
      await Promise.resolve()

      expect(useQueryStore.getState().tabs[TEST_TAB_ID].activeResultIndex).toBe(1)
      expect(useQueryStore.getState().tabs[TEST_TAB_ID].results[1].view.slot.queryId).toBe(
        'q2-newer'
      )
    })

    it('discards clean editState when switching result', () => {
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: makeTabState({
            content: 'SELECT 1; SELECT 2',
            tabStatus: 'success',
            connectionId: TEST_CONNECTION_ID,
            results: [
              resultWith({
                resultStatus: 'success',
                ...withRows([[1]]),
                view: {
                  edit: {
                    state: {
                      rowKey: { id: 1 },
                      originalValues: { id: 1 },
                      currentValues: { id: 1 },
                      modifiedColumns: new Set<string>(),
                      isNewRow: false,
                    },
                    rowIndex: 0,
                  },
                  slot: { queryId: 'q1', columns: ID_INT_COLUMNS, totalRows: 1 },
                },
              }),
              resultWith({
                resultStatus: 'success',
                ...withRows([['Alice']]),
                view: {
                  slot: {
                    queryId: 'q2',
                    columns: [{ name: 'name', dataType: 'VARCHAR' }],
                    totalRows: 1,
                  },
                },
              }),
            ],
          }),
        },
      })

      useQueryStore.getState().setActiveResultIndex(TEST_TAB_ID, 1)
      const tab = useQueryStore.getState().tabs[TEST_TAB_ID]
      expect(tab.activeResultIndex).toBe(1)
      // The clean editState should have been discarded
      expect(tab.results[0].view.edit.state).toBeNull()
      expect(tab.results[0].view.edit.rowIndex).toBeNull()
    })
  })

  // ---------------------------------------------------------------------------
  // Additional coverage: cancelQuery
  // ---------------------------------------------------------------------------

  // fetchPage tests removed — fetchPage action was removed in Phase 1

  // ---------------------------------------------------------------------------
  // Additional coverage: cleanupTab and cleanupConnection
  // ---------------------------------------------------------------------------

  // ---------------------------------------------------------------------------
  // Additional coverage: setViewMode for tab with no results
  // ---------------------------------------------------------------------------

  describe('useQueryStore — setViewMode edge cases', () => {
    it('creates a result with the new viewMode when tab has empty results', () => {
      useQueryStore.getState().setContent(TEST_TAB_ID, '')
      // tab-1 now has results: []
      useQueryStore.getState().setViewMode(activeQuerySurfaceRef(TEST_TAB_ID), 'form')

      const tab = useQueryStore.getState().tabs[TEST_TAB_ID]
      expect(tab.results.map((result) => result.view.mode)).toEqual(['form'])
    })
  })
})
