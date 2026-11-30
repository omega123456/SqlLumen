import { requireDefined } from '../../helpers/assertion-utils'
import { resultWith } from '../../helpers/query-store-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { rowsOf, withRows } from '../../helpers/query-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { useTableDataStore } from '../../../stores/table-data-store'
import { useQueryStore } from '../../../stores/query-store'
import { makeTableDataTabState } from '../../helpers/table-data-test-utils'
import { BACKGROUND_INACTIVE_SINCE, BOB_ROWS, RESTORED_TABLE_ROW } from './store.fixtures'
import type { TableDataTab } from '../../../types/schema'
import {
  setUpWorkspaceStoreTest,
  setBottomPanelEnabled,
  makeTab,
  makeSchemaTab,
  makeQueryTabState,
  evictedTableTabState,
  serveRestoredTableRow,
} from './test-helpers'

function seedActiveAliceResult(queryTabId: string): void {
  useQueryStore.setState({
    tabs: {
      [queryTabId]: makeQueryTabState({
        results: [
          resultWith({
            resultStatus: 'success',
            ...withRows([[1, 'alice']]),
            view: {
              slot: { queryId: 'query-1' },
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
  })
}

beforeEach(() => {
  setUpWorkspaceStoreTest()
})

describe('useWorkspaceStore — visible surface activation lifecycle', () => {
  it('marks the previously visible query result inactive when opening a new query tab', async () => {
    const firstQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
    useQueryStore.setState({
      tabs: {
        [firstQueryTabId]: makeQueryTabState({
          results: [
            resultWith({
              resultStatus: 'success',
              ...withRows([[1, 'alice']]),
              view: {
                slot: { queryId: 'query-1' },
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
    })

    const secondQueryTabId = useWorkspaceStore
      .getState()
      .openQueryTab(TEST_CONNECTION_ID, 'Query 2')

    await vi.waitFor(() => {
      expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(
        secondQueryTabId
      )
      expect(useQueryStore.getState().tabs[firstQueryTabId].results[0].view.residency.rows).toEqual(
        {
          status: 'resident',
          isActive: false,
          inactiveSince: expect.any(Number),
        }
      )
    })
  })

  it('marks a deduped standalone table-data surface active when openTab focuses it', async () => {
    useWorkspaceStore.getState().openTab(makeTab())
    useWorkspaceStore.getState().openTab(makeSchemaTab({ objectName: 'orders', label: 'orders' }))

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const tableTab = tabs.find((tab): tab is TableDataTab => tab.type === 'table-data')
    if (!tableTab) {
      throw new Error('Expected table tab')
    }

    useTableDataStore.setState({
      tabs: {
        [tableTab.id]: makeTableDataTabState({
          view: {
            slot: { queryId: 'table-page-1', viewRowCount: 1 },
            residency: {
              rows: {
                status: 'resident',
                isActive: false,
                inactiveSince: BACKGROUND_INACTIVE_SINCE,
              },
            },
          },
        }),
      },
    })

    useWorkspaceStore.getState().openTab(makeTab())

    await vi.waitFor(() => {
      expect(useTableDataStore.getState().tabs[tableTab.id].view.residency.rows).toEqual({
        status: 'resident',
        isActive: true,
        inactiveSince: null,
      })
    })
  })

  it('marks query result surfaces inactive and active when switching top-level tabs', () => {
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
    useWorkspaceStore.getState().openTab(makeSchemaTab({ objectName: 'orders', label: 'orders' }))
    const schemaTabId = useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].find((tab) => tab.type === 'schema-info')?.id

    if (!schemaTabId) {
      throw new Error('Expected schema tab')
    }

    seedActiveAliceResult(queryTabId)
    useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, queryTabId)

    useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, schemaTabId)

    let result = useQueryStore.getState().tabs[queryTabId].results[0]
    expect(result.view.residency.rows.isActive).toBe(false)
    expect(result.view.residency.rows.inactiveSince).toBeTypeOf('number')

    useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, queryTabId)

    result = useQueryStore.getState().tabs[queryTabId].results[0]
    expect(result.view.residency.rows.isActive).toBe(true)
    expect(result.view.residency.rows.inactiveSince).toBeNull()
  })

  it('restores standalone table-data rows through table-data store activation', async () => {
    useWorkspaceStore.getState().openTab(makeTab())
    useWorkspaceStore.getState().openTab(makeSchemaTab({ objectName: 'orders', label: 'orders' }))

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const tableTab = requireDefined(
      tabs.find((tab): tab is TableDataTab => tab.type === 'table-data'),
      'table-data tab'
    )
    const schemaTabId = requireDefined(
      tabs.find((tab) => tab.type === 'schema-info')?.id,
      'schema-info tab id'
    )

    useTableDataStore.setState({
      tabs: {
        [tableTab.id]: evictedTableTabState(),
      },
    })

    serveRestoredTableRow([1, 'alice'])

    useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, tableTab.id)
    useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, schemaTabId)
    useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, tableTab.id)

    await vi.waitFor(() => {
      expect(rowsOf(tableTab.id, 0)).toEqual([[1, 'alice']])
      expect(useTableDataStore.getState().tabs[tableTab.id].view.residency.rows).toMatchObject({
        status: 'resident',
        isActive: true,
        inactiveSince: null,
      })
    })
  })

  it('switches bottom-panel visibility between result and table-data surfaces', async () => {
    setBottomPanelEnabled(true)
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
    useWorkspaceStore.getState().openTab(makeTab())

    const tableTab = requireDefined(
      useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID].find(
          (tab): tab is TableDataTab => tab.type === 'table-data'
        ),
      'scoped table-data tab'
    )

    seedActiveAliceResult(queryTabId)
    useTableDataStore.setState({
      tabs: {
        [tableTab.id]: evictedTableTabState(),
      },
    })
    serveRestoredTableRow(RESTORED_TABLE_ROW)

    useQueryStore.getState().setActiveBottomPanelItem(queryTabId, {
      type: 'table-data',
      tabId: tableTab.id,
    })

    await vi.waitFor(() => {
      expect(
        useQueryStore.getState().tabs[queryTabId].results[0].view.residency.rows.isActive
      ).toBe(false)
      expect(rowsOf(tableTab.id, 0)).toEqual([RESTORED_TABLE_ROW])
      expect(useTableDataStore.getState().tabs[tableTab.id].view.residency.rows.isActive).toBe(true)
    })

    useQueryStore.getState().setActiveBottomPanelItem(queryTabId, { type: 'result' })

    await vi.waitFor(() => {
      expect(useTableDataStore.getState().tabs[tableTab.id].view.residency.rows.isActive).toBe(
        false
      )
      expect(
        useQueryStore.getState().tabs[queryTabId].results[0].view.residency.rows.isActive
      ).toBe(true)
    })
  })

  it('keeps hidden results inactive when changing active result index and activates the new visible result', async () => {
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')

    useQueryStore.setState({
      tabs: {
        [queryTabId]: makeQueryTabState({
          results: [
            resultWith({
              resultStatus: 'success',
              ...withRows([[1, 'alice']]),
              view: {
                slot: { queryId: 'query-1' },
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
              ...withRows(BOB_ROWS),
              view: {
                slot: { queryId: 'query-2' },
                residency: {
                  rows: {
                    status: 'resident',
                    isActive: false,
                    inactiveSince: null,
                  },
                },
              },
            }),
          ],
          activeResultIndex: 0,
        }),
      },
    })

    useQueryStore.getState().setActiveBottomPanelItem(queryTabId, { type: 'result' })
    useQueryStore.getState().setActiveResultIndex(queryTabId, 1)

    await vi.waitFor(() => {
      const results = useQueryStore.getState().tabs[queryTabId].results
      expect(results[0].view.residency.rows.isActive).toBe(false)
      expect(results[1].view.residency.rows.isActive).toBe(true)
    })

    useQueryStore.getState().setActiveBottomPanelItem(queryTabId, {
      type: 'table-data',
      tabId: 'table-hidden',
    })
    useQueryStore.getState().setActiveResultIndex(queryTabId, 0)

    const results = useQueryStore.getState().tabs[queryTabId].results
    expect(results[0].view.residency.rows.isActive).toBe(false)
    expect(results[1].view.residency.rows.isActive).toBe(false)
  })
})
