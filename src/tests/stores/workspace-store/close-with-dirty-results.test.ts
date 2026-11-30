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
  const secondRowId = 2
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
                  rowKey: { id: secondRowId },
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

describe('useWorkspaceStore — closeTab query-editor with dirty non-active result', () => {
  beforeEach(() => {
    ipc.override('evict_results', () => null)
  })

  it('switches to dirty result and sets pendingNavigationAction when dirty result is non-active', () => {
    const tabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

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

    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, tabId)

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    expect(tabSummaries(tabs)).toEqual([{ type: 'query-editor', label: 'Query 1' }])
    expect(tabs[0].id).toBe(tabId)

    const queryTab = useQueryStore.getState().tabs[tabId]
    expect(queryTab?.activeResultIndex).toBe(1)
    expect(queryTab?.results[0]?.view.residency.rows.isActive).toBe(false)
    expect(queryTab?.results[1]?.view.residency.rows.isActive).toBe(true)

    expect(getActiveResult(queryTab).view.prompts.pendingNavigation).not.toBeNull()
  })

  it('uses requestNavigationAction when dirty result IS the active result', () => {
    const tabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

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

    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, tabId)

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    expect(tabSummaries(tabs)).toEqual([{ type: 'query-editor', label: 'Query 1' }])

    const queryTab = useQueryStore.getState().tabs[tabId]
    expect(getActiveResult(queryTab).view.prompts.pendingNavigation).not.toBeNull()
  })

  it('loops through multiple dirty results before closing (resolve first → check next)', () => {
    const tabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

    seedDirtyFirstAndLastResults(tabId)

    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, tabId)

    expect(tabSummaries(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID])).toEqual(
      [{ type: 'query-editor', label: 'Query 1' }]
    )

    let queryTab = useQueryStore.getState().tabs[tabId]
    expect(queryTab?.activeResultIndex).toBe(0)
    expect(getActiveResult(queryTab).view.prompts.pendingNavigation).not.toBeNull()

    discardActiveResultAndConfirmNavigation(tabId)

    queryTab = useQueryStore.getState().tabs[tabId]
    expect(tabSummaries(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID])).toEqual(
      [{ type: 'query-editor', label: 'Query 1' }]
    )
    expect(queryTab?.activeResultIndex).toBe(NEXT_DIRTY_RESULT_INDEX)
    expect(getActiveResult(queryTab).view.prompts.pendingNavigation).not.toBeNull()

    discardActiveResultAndConfirmNavigation(tabId)

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID] ?? []
    expect(tabs).toEqual([])
  })

  it('closes query-editor tab normally when no results are dirty', () => {
    const tabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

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

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID] ?? []
    expect(tabs).toEqual([])
  })
})
