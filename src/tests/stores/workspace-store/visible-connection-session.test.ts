import { resultWith } from '../../helpers/query-store-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { seedVisibleConnection } from '../../helpers/workspace-test-utils'
import { rowsOf, withRows } from '../../helpers/query-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { useTableDataStore } from '../../../stores/table-data-store'
import { useQueryStore } from '../../../stores/query-store'
import {
  BACKGROUND_INACTIVE_SINCE,
  BOB_ROWS,
  GHOST_ROWS,
  VISIBLE_RESTORED_TABLE_ROW,
} from './store.fixtures'
import type { TableDataTab } from '../../../types/schema'
import {
  setUpWorkspaceStoreTest,
  makeTab,
  makeQueryTabState,
  evictedTableTabState,
  serveRestoredTableRow,
} from './test-helpers'

beforeEach(() => {
  setUpWorkspaceStoreTest()
})

describe('useWorkspaceStore — setVisibleConnectionSession', () => {
  function seedActiveQueryResult(
    connectionId: string,
    title: string,
    queryId: string
  ): { queryTabId: string } {
    const queryTabId = useWorkspaceStore.getState().openQueryTab(connectionId, title)
    useQueryStore.setState((state) => ({
      tabs: {
        ...state.tabs,
        [queryTabId]: makeQueryTabState({
          connectionId: connectionId,
          results: [
            resultWith({
              resultStatus: 'success',
              ...withRows([[1, 'alice']]),
              view: {
                slot: { queryId: queryId },
                residency: {
                  rows: {
                    status: 'resident',
                    isActive: true,
                    inactiveSince: null,
                  },
                },
              },
            }),
          ],
        }),
      },
    }))
    return { queryTabId }
  }

  it('is a no-op when the visible session does not change', () => {
    const { queryTabId } = seedActiveQueryResult(TEST_CONNECTION_ID, 'Query 1', 'query-1')

    useWorkspaceStore.getState().setVisibleConnectionSession(TEST_CONNECTION_ID)

    const result = useQueryStore.getState().tabs[queryTabId].results[0]
    expect(useWorkspaceStore.getState().visibleConnectionSessionId).toBe(TEST_CONNECTION_ID)
    expect(result.view.residency.rows.isActive).toBe(true)
    expect(result.view.residency.rows.inactiveSince).toBeNull()
  })

  it('marks the previously visible surface inactive and the newly visible surface active', () => {
    const { queryTabId: firstTabId } = seedActiveQueryResult(
      TEST_CONNECTION_ID,
      'Query 1',
      'query-1'
    )

    // conn-2 has its own query tab with an inactive resident result.
    const secondTabId = useWorkspaceStore.getState().openQueryTab('conn-2', 'Query 2')
    useQueryStore.setState((state) => ({
      tabs: {
        ...state.tabs,
        [secondTabId]: makeQueryTabState({
          connectionId: 'conn-2',
          results: [
            resultWith({
              resultStatus: 'success',
              ...withRows(BOB_ROWS),
              view: {
                slot: { queryId: 'query-2' },
                residency: {
                  rows: {
                    status: 'resident',
                    isActive: false,
                    inactiveSince: BACKGROUND_INACTIVE_SINCE,
                  },
                },
              },
            }),
          ],
        }),
      },
    }))

    useWorkspaceStore.getState().setVisibleConnectionSession('conn-2')

    expect(useWorkspaceStore.getState().visibleConnectionSessionId).toBe('conn-2')
    const previous = useQueryStore.getState().tabs[firstTabId].results[0]
    expect(previous.view.residency.rows.isActive).toBe(false)
    expect(previous.view.residency.rows.inactiveSince).toBeTypeOf('number')
    const next = useQueryStore.getState().tabs[secondTabId].results[0]
    expect(next.view.residency.rows.isActive).toBe(true)
    expect(next.view.residency.rows.inactiveSince).toBeNull()
  })

  it('only deactivates the previous surface when the new session has no active tab', () => {
    const { queryTabId } = seedActiveQueryResult(TEST_CONNECTION_ID, 'Query 1', 'query-1')

    useWorkspaceStore.getState().setVisibleConnectionSession('conn-empty')

    expect(useWorkspaceStore.getState().visibleConnectionSessionId).toBe('conn-empty')
    const result = useQueryStore.getState().tabs[queryTabId].results[0]
    expect(result.view.residency.rows.isActive).toBe(false)
    expect(result.view.residency.rows.inactiveSince).toBeTypeOf('number')
  })

  it('deactivates the previous surface and reveals nothing when cleared with an empty session', () => {
    const { queryTabId } = seedActiveQueryResult(TEST_CONNECTION_ID, 'Query 1', 'query-1')

    useWorkspaceStore.getState().setVisibleConnectionSession('')

    expect(useWorkspaceStore.getState().visibleConnectionSessionId).toBe('')
    const result = useQueryStore.getState().tabs[queryTabId].results[0]
    expect(result.view.residency.rows.isActive).toBe(false)
    expect(result.view.residency.rows.inactiveSince).toBeTypeOf('number')
  })

  it('does not activate row payloads when a background connection changes its active tab', async () => {
    // conn-1 is visible (top-level beforeEach). conn-2 is a background connection.
    const backgroundTabId = useWorkspaceStore.getState().openQueryTab('conn-2', 'Background')
    useQueryStore.setState((state) => ({
      tabs: {
        ...state.tabs,
        [backgroundTabId]: makeQueryTabState({
          connectionId: 'conn-2',
          results: [
            resultWith({
              resultStatus: 'success',
              ...withRows(GHOST_ROWS),
              view: {
                slot: { queryId: 'bg-query' },
                residency: {
                  rows: {
                    status: 'resident',
                    isActive: false,
                    inactiveSince: BACKGROUND_INACTIVE_SINCE,
                  },
                },
              },
            }),
          ],
        }),
      },
    }))

    const secondBackgroundTabId = useWorkspaceStore
      .getState()
      .openQueryTab('conn-2', 'Background 2')

    // Selecting a tab in a background connection must not run activation effects.
    useWorkspaceStore.getState().setActiveTab('conn-2', secondBackgroundTabId)

    await vi.waitFor(() => {
      expect(useWorkspaceStore.getState().activeTabByConnection['conn-2']).toBe(
        secondBackgroundTabId
      )
    })
    // The previously-active background surface remains untouched (still inactive).
    const result = useQueryStore.getState().tabs[backgroundTabId].results[0]
    expect(result.view.residency.rows.isActive).toBe(false)
    expect(result.view.residency.rows.inactiveSince).toBe(BACKGROUND_INACTIVE_SINCE)
  })

  it('restores scoped standalone table-data rows when its connection becomes visible', async () => {
    // Start conn-bg as a background connection (no globally visible workspace).
    seedVisibleConnection('')

    useWorkspaceStore.getState().openTab(makeTab({ connectionId: 'conn-bg' }))
    const tableTab = useWorkspaceStore
      .getState()
      .tabsByConnection['conn-bg'].find((tab): tab is TableDataTab => tab.type === 'table-data')

    if (!tableTab) {
      throw new Error('Expected table-data tab')
    }

    useTableDataStore.setState({
      tabs: {
        [tableTab.id]: evictedTableTabState(),
      },
    })

    serveRestoredTableRow(VISIBLE_RESTORED_TABLE_ROW)

    useWorkspaceStore.getState().setVisibleConnectionSession('conn-bg')

    await vi.waitFor(() => {
      expect(rowsOf(tableTab.id, 0)).toEqual([VISIBLE_RESTORED_TABLE_ROW])
      expect(useTableDataStore.getState().tabs[tableTab.id].view.residency.rows).toMatchObject({
        status: 'resident',
        isActive: true,
        inactiveSince: null,
      })
    })
  })
})
