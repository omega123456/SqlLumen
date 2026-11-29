import { resultWith } from '../../helpers/query-store-fixtures'
import { getActiveResult } from '../../../stores/query-store'
import { beforeEach, describe, expect, it } from 'vitest'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { makeTabState } from '../../helpers/query-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { useQueryStore, activeQuerySurfaceRef } from '../../../stores/query-store'
import { ipc } from '../../ipc-mock'
import { NEXT_DIRTY_RESULT_INDEX } from './store.fixtures'
import { setUpWorkspaceStoreTest, tabSummaries } from './test-helpers'

function seedDirtyFirstAndLastResults(tabId: string): void {
  // Two dirty results: index 0 and index 2
  useQueryStore.setState({
    tabs: {
      [tabId]: makeTabState({
        content: 'SELECT 1; SELECT 2; SELECT 3',
        tabStatus: 'success',
        connectionId: TEST_CONNECTION_ID,
        activeResultIndex: 1,
        results: [
          resultWith({
            resultStatus: 'success',
            view: {
              slot: { queryId: 'q1' },
              edit: {
                state: {
                  rowKey: { id: 1 },
                  originalValues: { name: 'Alice' },
                  currentValues: { name: 'Modified1' },
                  modifiedColumns: new Set(['name']),
                  isNewRow: false,
                },
                rowIndex: 0,
              },
            },
          }),
          resultWith({
            resultStatus: 'success',
            view: { slot: { queryId: 'q2' } },
          }),
          resultWith({
            resultStatus: 'success',
            view: {
              slot: { queryId: 'q3' },
              edit: {
                state: {
                  rowKey: { id: 2 },
                  originalValues: { email: 'a@b.com' },
                  currentValues: { email: 'x@y.com' },
                  modifiedColumns: new Set(['email']),
                  isNewRow: false,
                },
                rowIndex: 0,
              },
            },
          }),
        ],
      }),
    },
  })
}

function discardActiveResultAndConfirmNavigation(tabId: string): void {
  useQueryStore.getState().discardCurrentRow(activeQuerySurfaceRef(tabId))
  const pendingNavigation = getActiveResult(useQueryStore.getState().tabs[tabId]).view.prompts
    .pendingNavigation
  useQueryStore.setState((prev) => ({
    tabs: {
      ...prev.tabs,
      [tabId]: { ...prev.tabs[tabId], pendingNavigationAction: null },
    },
  }))
  pendingNavigation?.()
}

beforeEach(() => {
  setUpWorkspaceStoreTest()
})

// ---------------------------------------------------------------------------
// Close-tab guard: query-editor with dirty non-active results
// ---------------------------------------------------------------------------

describe('useWorkspaceStore — closeTab query-editor with dirty non-active result', () => {
  beforeEach(() => {
    ipc.override('evict_results', () => null)
  })

  it('switches to dirty result and sets pendingNavigationAction when dirty result is non-active', () => {
    // Open a query-editor tab
    const tabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

    // Set up query store with a dirty non-active result (index 1 is dirty, active is 0)
    useQueryStore.setState({
      tabs: {
        [tabId]: makeTabState({
          content: 'SELECT 1; SELECT 2',
          tabStatus: 'success',
          connectionId: TEST_CONNECTION_ID,
          results: [
            resultWith({
              resultStatus: 'success',
              view: {
                slot: { queryId: 'q1' },
                residency: {
                  rows: {
                    status: 'resident',
                    isActive: true,
                    inactiveSince: null,
                  },
                },
              },
            }),
            resultWith({
              resultStatus: 'success',
              view: {
                slot: { queryId: 'q2' },
                residency: {
                  rows: {
                    status: 'resident',
                    isActive: false,
                    inactiveSince: null,
                  },
                },
                edit: {
                  state: {
                    rowKey: { id: 1 },
                    originalValues: { name: 'Alice' },
                    currentValues: { name: 'Bob' },
                    modifiedColumns: new Set(['name']),
                    isNewRow: false,
                  },
                  rowIndex: 0,
                },
              },
            }),
          ],
        }),
      },
    })

    // Try to close the tab
    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, tabId)

    // Tab should NOT have been closed — it should still exist with pendingClose
    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    expect(tabSummaries(tabs)).toEqual([{ type: 'query-editor', label: 'Query 1' }])
    expect(tabs[0].id).toBe(tabId)

    // The query store should have switched activeResultIndex to the dirty result
    const queryTab = useQueryStore.getState().tabs[tabId]
    expect(queryTab?.activeResultIndex).toBe(1)
    expect(queryTab?.results[0]?.view.residency.rows.isActive).toBe(false)
    expect(queryTab?.results[1]?.view.residency.rows.isActive).toBe(true)

    // The query store should have a pendingNavigationAction set
    expect(getActiveResult(queryTab).view.prompts.pendingNavigation).not.toBeNull()
  })

  it('uses requestNavigationAction when dirty result IS the active result', () => {
    // Open a query-editor tab
    const tabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

    // Set up query store with a dirty ACTIVE result (index 0 is dirty and active)
    useQueryStore.setState({
      tabs: {
        [tabId]: makeTabState({
          content: 'SELECT 1; SELECT 2',
          tabStatus: 'success',
          connectionId: TEST_CONNECTION_ID,
          results: [
            resultWith({
              resultStatus: 'success',
              view: {
                slot: { queryId: 'q1' },
                edit: {
                  state: {
                    rowKey: { id: 1 },
                    originalValues: { name: 'Alice' },
                    currentValues: { name: 'Bob' },
                    modifiedColumns: new Set(['name']),
                    isNewRow: false,
                  },
                  rowIndex: 0,
                },
              },
            }),
            resultWith({
              resultStatus: 'success',
              view: { slot: { queryId: 'q2' } },
            }),
          ],
        }),
      },
    })

    // Try to close the tab
    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, tabId)

    // Tab should NOT have been closed
    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    expect(tabSummaries(tabs)).toEqual([{ type: 'query-editor', label: 'Query 1' }])

    // requestNavigationAction should have set the pending action
    const queryTab = useQueryStore.getState().tabs[tabId]
    expect(getActiveResult(queryTab).view.prompts.pendingNavigation).not.toBeNull()
  })

  it('loops through multiple dirty results before closing (resolve first → check next)', () => {
    const tabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

    seedDirtyFirstAndLastResults(tabId)

    // Trigger close
    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, tabId)

    // Tab should still be open
    expect(tabSummaries(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID])).toEqual(
      [{ type: 'query-editor', label: 'Query 1' }]
    )

    // Should have switched to first dirty result (index 0) and set pendingNavigationAction
    let queryTab = useQueryStore.getState().tabs[tabId]
    expect(queryTab?.activeResultIndex).toBe(0)
    expect(getActiveResult(queryTab).view.prompts.pendingNavigation).not.toBeNull()

    discardActiveResultAndConfirmNavigation(tabId)

    // Now the loop should have found result 2 as the next dirty result
    queryTab = useQueryStore.getState().tabs[tabId]
    // Tab should STILL be open (result 2 is still dirty)
    expect(tabSummaries(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID])).toEqual(
      [{ type: 'query-editor', label: 'Query 1' }]
    )
    expect(queryTab?.activeResultIndex).toBe(NEXT_DIRTY_RESULT_INDEX)
    expect(getActiveResult(queryTab).view.prompts.pendingNavigation).not.toBeNull()

    discardActiveResultAndConfirmNavigation(tabId)

    // Now all results are clean — tab should be closed
    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID] ?? []
    expect(tabs).toEqual([])
  })

  it('closes query-editor tab normally when no results are dirty', () => {
    const tabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

    // Set up query store with clean results
    useQueryStore.setState({
      tabs: {
        [tabId]: makeTabState({
          content: 'SELECT 1; SELECT 2',
          tabStatus: 'success',
          connectionId: TEST_CONNECTION_ID,
          results: [
            resultWith({
              resultStatus: 'success',
              view: { slot: { queryId: 'q1' } },
            }),
            resultWith({
              resultStatus: 'success',
              view: { slot: { queryId: 'q2' } },
            }),
          ],
        }),
      },
    })

    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, tabId)

    // Tab should have been closed
    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID] ?? []
    expect(tabs).toEqual([])
  })
})
