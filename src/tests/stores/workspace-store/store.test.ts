import { resultWith } from '../../helpers/query-store-fixtures'
import { getActiveResult } from '../../../stores/query-store'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import {
  requireActiveTabId,
  requireTabOfType,
  resetWorkspaceStore,
  seedVisibleConnection,
} from '../../helpers/workspace-test-utils'
import { requireDefined } from '../../helpers/assertion-utils'
import {
  designerTabInput,
  objectEditorTabInput,
  schemaInfoTabInput,
  tableDataTabInput,
} from '../../helpers/workspace-tab-fixtures'
import { makeTabState, rowsOf, withRows } from '../../helpers/query-test-utils'
import { resetSettingsStore, settingsWith } from '../../helpers/settings-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { useTableDataStore } from '../../../stores/table-data-store'
import { useTableDesignerStore } from '../../../stores/table-designer-store'
import { useObjectEditorStore } from '../../../stores/object-editor-store'
import {
  useQueryStore,
  type TabQueryState,
  activeQuerySurfaceRef,
} from '../../../stores/query-store'
import { useAiStore } from '../../../stores/ai-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { makeAiTabState } from '../../helpers/ai-test-utils'
import { makeTableDataTabState } from '../../helpers/table-data-test-utils'
import { ipc } from '../../ipc-mock'
import {
  BACKGROUND_INACTIVE_SINCE,
  BOB_ROWS,
  GHOST_ROWS,
  NEXT_DIRTY_RESULT_INDEX,
  PAST_PINNED_TABS_INDEX,
  PINNED_TAB_COUNT,
  RESTORED_QUERY_ROWS,
  RESTORED_TABLE_ROW,
  TWO_TABS_PER_GROUP,
  VISIBLE_RESTORED_TABLE_ROW,
  VISIBLE_SESSION_RESTORED_ROWS,
} from './store.fixtures'
import type {
  TableDataTab,
  SchemaInfoTab,
  TableDesignerTab,
  ObjectEditorTab,
  WorkspaceTab,
} from '../../../types/schema'

beforeEach(() => {
  resetWorkspaceStore({ visibleConnectionSessionId: TEST_CONNECTION_ID })
  useTableDataStore.setState({ tabs: {} })
  useTableDesignerStore.setState({ tabs: {} })
  useObjectEditorStore.setState({ tabs: {} })
  useAiStore.setState({ tabs: {} })
  resetSettingsStore(settingsWith({ 'results.tableTabsInBottomPanel': 'false' }))
})

function tabSummaries(tabs: WorkspaceTab[]) {
  return tabs.map((tab) => ({ type: tab.type, label: tab.label }))
}

function setBottomPanelEnabled(enabled: boolean) {
  useSettingsStore.setState((state) => ({
    ...state,
    settings: {
      ...state.settings,
      'results.tableTabsInBottomPanel': enabled ? 'true' : 'false',
    },
  }))
}

function makeTab(overrides: Partial<Omit<TableDataTab, 'id'>> = {}): Omit<TableDataTab, 'id'> {
  return tableDataTabInput({ databaseName: 'mydb', ...overrides })
}

function makeSchemaTab(
  overrides: Partial<Omit<SchemaInfoTab, 'id'>> = {}
): Omit<SchemaInfoTab, 'id'> {
  return schemaInfoTabInput({ databaseName: 'mydb', ...overrides })
}

function makeDesignerTab(
  overrides: Partial<Omit<TableDesignerTab, 'id'>> = {}
): Omit<TableDesignerTab, 'id'> {
  return designerTabInput({ databaseName: 'mydb', ...overrides })
}

function makeObjectEditorTab(
  overrides: Partial<Omit<ObjectEditorTab, 'id'>> = {}
): Omit<ObjectEditorTab, 'id'> {
  return objectEditorTabInput({
    label: 'Stored Procedure: my_proc',
    databaseName: 'mydb',
    objectName: 'my_proc',
    objectType: 'procedure',
    ...overrides,
  })
}

function makeQueryTabState(overrides: Partial<TabQueryState> = {}): TabQueryState {
  return makeTabState({
    content: 'SELECT * FROM users',
    tabStatus: 'success',
    connectionId: TEST_CONNECTION_ID,
    results: [resultWith({ resultStatus: 'success', view: { slot: { queryId: 'q-validate-1' } } })],
    ...overrides,
  })
}

function evictedTableTabState() {
  return makeTableDataTabState({
    view: {
      slot: { queryId: 'table-page-1', viewRowCount: 1 },
      residency: { rows: { status: 'evicted', isActive: false, inactiveSince: Date.now() } },
    },
  })
}

function dirtyTableTabState() {
  return makeTableDataTabState({
    view: {
      edit: {
        rowIndex: 0,
        state: {
          rowKey: { id: 1 },
          originalValues: { name: 'Alice' },
          currentValues: { name: 'Bob' },
          modifiedColumns: new Set(['name']),
          isNewRow: false,
        },
      },
    },
  })
}

function serveRestoredTableRow(row: unknown[]) {
  ipc.override('fetch_result_window', () => ({
    offset: 0,
    rows: [row],
    baseIndices: [0],
    viewRowCount: 1,
    viewVersion: 0,
  }))
}

describe('useWorkspaceStore — openTab', () => {
  it('creates a new tab and sets it active', () => {
    useWorkspaceStore.getState().openTab(makeTab())

    const state = useWorkspaceStore.getState()
    expect(tabSummaries(state.tabsByConnection[TEST_CONNECTION_ID])).toEqual([
      { type: 'table-data', label: 'users' },
    ])
    expect(state.tabsByConnection[TEST_CONNECTION_ID][0].label).toBe('users')
    expect(state.activeTabByConnection[TEST_CONNECTION_ID]).toBe(
      state.tabsByConnection[TEST_CONNECTION_ID][0].id
    )
  })

  it('focuses existing tab when same connectionId + database + object + type (dedup)', () => {
    useWorkspaceStore.getState().openTab(makeTab())
    const firstTabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'orders', label: 'orders' }))
    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).not.toBe(
      firstTabId
    )

    useWorkspaceStore.getState().openTab(makeTab())

    const state = useWorkspaceStore.getState()
    expect(tabSummaries(state.tabsByConnection[TEST_CONNECTION_ID])).toEqual([
      { type: 'table-data', label: 'users' },
      { type: 'table-data', label: 'orders' },
    ])
    expect(state.activeTabByConnection[TEST_CONNECTION_ID]).toBe(firstTabId)
  })

  it('creates a new tab when same object but different type', () => {
    useWorkspaceStore.getState().openTab(makeTab({ type: 'table-data' }))
    useWorkspaceStore.getState().openTab(makeSchemaTab({ type: 'schema-info' }))

    const state = useWorkspaceStore.getState()
    expect(tabSummaries(state.tabsByConnection[TEST_CONNECTION_ID])).toEqual([
      { type: 'table-data', label: 'users' },
      { type: 'schema-info', label: 'users' },
    ])
  })

  it('dedups table-designer tabs by object identity', () => {
    useWorkspaceStore.getState().openTab(makeDesignerTab())
    const firstId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    useWorkspaceStore.getState().openTab(makeDesignerTab())

    const state = useWorkspaceStore.getState()
    expect(tabSummaries(state.tabsByConnection[TEST_CONNECTION_ID])).toEqual([
      { type: 'table-designer', label: 'users' },
    ])
    expect(state.activeTabByConnection[TEST_CONNECTION_ID]).toBe(firstId)
  })

  it('scopes table-data tabs to the active query tab when the setting is enabled', () => {
    setBottomPanelEnabled(true)
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

    useWorkspaceStore.getState().openTab(makeTab())

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const tableTab = tabs.find((tab) => tab.type === 'table-data')
    expect(tableTab).toMatchObject({ type: 'table-data', parentQueryTabId: queryTabId })
    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(queryTabId)
    expect(useQueryStore.getState().getTabState(queryTabId).activeBottomPanelItem).toEqual({
      type: 'table-data',
      tabId: tableTab?.id,
    })
  })

  it('auto-creates a query tab when opening scoped table data without an active query tab', () => {
    setBottomPanelEnabled(true)

    useWorkspaceStore.getState().openTab(makeTab())

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const queryTab = tabs.find((tab) => tab.type === 'query-editor')
    const tableTab = tabs.find((tab) => tab.type === 'table-data')
    expect(queryTab).toBeDefined()
    expect(tableTab).toMatchObject({ type: 'table-data', parentQueryTabId: queryTab?.id })
    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(
      queryTab?.id
    )
  })

  it('allows the same table in different query scopes', () => {
    setBottomPanelEnabled(true)
    const queryTabOne = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
    useWorkspaceStore.getState().openTab(makeTab())

    const queryTabTwo = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 2')
    useWorkspaceStore.getState().openTab(makeTab())

    const tableTabs = useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].filter(
        (tab): tab is TableDataTab => tab.type === 'table-data'
      )

    expect(tabSummaries(tableTabs)).toEqual([
      { type: 'table-data', label: 'users' },
      { type: 'table-data', label: 'users' },
    ])
    expect(tableTabs.map((tab) => tab.parentQueryTabId)).toEqual([queryTabOne, queryTabTwo])
  })

  it('normalizes existing scoped table-data tabs back to standalone when the setting is disabled', () => {
    setBottomPanelEnabled(true)
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)
    useWorkspaceStore.getState().openTab(makeTab())

    setBottomPanelEnabled(false)
    useWorkspaceStore
      .getState()
      .openTab(makeSchemaTab({ objectName: 'orders', label: 'orders', type: 'schema-info' }))

    const tableTab = useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].find(
        (tab): tab is TableDataTab => tab.type === 'table-data'
      )
    expect(queryTabId).toBeTruthy()
    expect(tableTab?.parentQueryTabId).toBeUndefined()
  })

  it('deduplicates identical standalone table-data tabs while normalizing scoped tabs', () => {
    useWorkspaceStore.getState().openTab(makeTab())
    const standaloneTabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    setBottomPanelEnabled(true)
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)
    useWorkspaceStore.getState().openTab(makeTab())
    const scopedTableTab = requireDefined(
      useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID].find(
          (tab) => tab.type === 'table-data' && tab.parentQueryTabId === queryTabId
        ),
      'scoped table tab'
    )
    useQueryStore.getState().setActiveBottomPanelItem(queryTabId, {
      type: 'table-data',
      tabId: scopedTableTab.id,
    })

    useWorkspaceStore.getState().normalizeTableDataTabScopes()

    const tableTabs = useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].filter(
        (tab): tab is TableDataTab => tab.type === 'table-data'
      )

    expect(tabSummaries(tableTabs)).toEqual([{ type: 'table-data', label: 'users' }])
    expect(tableTabs[0].id).toBe(standaloneTabId)
    expect(tableTabs[0].parentQueryTabId).toBeUndefined()
    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(
      standaloneTabId
    )
  })
})

describe('useWorkspaceStore — query result validation on activation', () => {
  it('touches active query results when a query tab becomes active', () => {
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
    const queryTab = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0]

    useQueryStore.setState({
      tabs: {
        [queryTab.id]: makeQueryTabState(),
      },
    })

    useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, queryTab.id)

    expect(ipc.payloads('touch_results')).toEqual([
      { connectionId: TEST_CONNECTION_ID, tabId: queryTab.id },
    ])
  })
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
    const tableTab = tabs.find((tab): tab is TableDataTab => tab.type === 'table-data')
    const schemaTabId = tabs.find((tab) => tab.type === 'schema-info')?.id

    if (!tableTab || !schemaTabId) {
      throw new Error('Expected tabs')
    }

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

    const tableTab = useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].find(
        (tab): tab is TableDataTab => tab.type === 'table-data'
      )

    if (!tableTab) {
      throw new Error('Expected scoped table-data tab')
    }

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

describe('useWorkspaceStore — openTab (object-editor)', () => {
  it('creates a new object-editor tab and sets it active', () => {
    useWorkspaceStore.getState().openTab(makeObjectEditorTab())

    const state = useWorkspaceStore.getState()
    expect(tabSummaries(state.tabsByConnection[TEST_CONNECTION_ID])).toEqual([
      { type: 'object-editor', label: 'Stored Procedure: my_proc' },
    ])
    const tab = requireTabOfType(state.tabsByConnection[TEST_CONNECTION_ID][0], 'object-editor')
    expect(tab.type).toBe('object-editor')
    expect(tab.objectType).toBe('procedure')
    expect(tab.objectName).toBe('my_proc')
  })

  it('dedups object-editor tabs by connectionId + databaseName + objectName + type + objectType', () => {
    useWorkspaceStore.getState().openTab(makeObjectEditorTab())
    const firstId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    useWorkspaceStore.getState().openTab(makeObjectEditorTab())

    const state = useWorkspaceStore.getState()
    expect(tabSummaries(state.tabsByConnection[TEST_CONNECTION_ID])).toEqual([
      { type: 'object-editor', label: 'Stored Procedure: my_proc' },
    ])
    expect(state.activeTabByConnection[TEST_CONNECTION_ID]).toBe(firstId)
  })

  it('allows two object-editor tabs for same-named objects of different types', () => {
    useWorkspaceStore.getState().openTab(
      makeObjectEditorTab({
        objectName: 'my_obj',
        objectType: 'procedure',
        label: 'Stored Procedure: my_obj',
      })
    )
    useWorkspaceStore.getState().openTab(
      makeObjectEditorTab({
        objectName: 'my_obj',
        objectType: 'function',
        label: 'Function: my_obj',
      })
    )

    const state = useWorkspaceStore.getState()
    expect(tabSummaries(state.tabsByConnection[TEST_CONNECTION_ID])).toEqual([
      { type: 'object-editor', label: 'Stored Procedure: my_obj' },
      { type: 'object-editor', label: 'Function: my_obj' },
    ])
    expect(
      requireTabOfType(state.tabsByConnection[TEST_CONNECTION_ID][0], 'object-editor').objectType
    ).toBe('procedure')
    expect(
      requireTabOfType(state.tabsByConnection[TEST_CONNECTION_ID][1], 'object-editor').objectType
    ).toBe('function')
  })

  it('dedups create-mode tabs by placeholder name and objectType', () => {
    useWorkspaceStore.getState().openTab(
      makeObjectEditorTab({
        objectName: 'new_procedure',
        objectType: 'procedure',
        mode: 'create',
      })
    )
    const firstId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    useWorkspaceStore.getState().openTab(
      makeObjectEditorTab({
        objectName: 'new_procedure',
        objectType: 'procedure',
        mode: 'create',
      })
    )

    const state = useWorkspaceStore.getState()
    expect(tabSummaries(state.tabsByConnection[TEST_CONNECTION_ID])).toEqual([
      { type: 'object-editor', label: 'Stored Procedure: my_proc' },
    ])
    expect(state.activeTabByConnection[TEST_CONNECTION_ID]).toBe(firstId)
  })
})

describe('useWorkspaceStore — openQueryTab', () => {
  it('creates a new query-editor tab with auto-incrementing label', () => {
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)
    const state = useWorkspaceStore.getState()
    expect(tabSummaries(state.tabsByConnection[TEST_CONNECTION_ID])).toEqual([
      { type: 'query-editor', label: 'Query 1' },
    ])
    expect(state.tabsByConnection[TEST_CONNECTION_ID][0].type).toBe('query-editor')
    expect(state.tabsByConnection[TEST_CONNECTION_ID][0].label).toBe('Query 1')
  })
})

describe('useWorkspaceStore — renameQueryTab', () => {
  it('renames query-editor tabs only', () => {
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Old Name')
    useWorkspaceStore.getState().openTab(makeTab({ label: 'users' }))
    const dataTabId = useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].find((tab) => tab.type === 'table-data')?.id

    useWorkspaceStore.getState().renameQueryTab(TEST_CONNECTION_ID, queryTabId, 'New name')
    if (!dataTabId) {
      throw new Error('Expected table-data tab id')
    }
    useWorkspaceStore.getState().renameQueryTab(TEST_CONNECTION_ID, dataTabId, 'Nope')

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const queryTab = tabs.find((tab) => tab.id === queryTabId)
    const dataTab = tabs.find((tab) => tab.id === dataTabId)
    expect(queryTab?.label).toBe('New name')
    expect(dataTab?.label).toBe('users')
  })

  it('rejects blank and whitespace-only labels', () => {
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Original')
    useWorkspaceStore.getState().renameQueryTab(TEST_CONNECTION_ID, queryTabId, '   ')
    useWorkspaceStore.getState().renameQueryTab(TEST_CONNECTION_ID, queryTabId, '')

    const queryTab = useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].find((tab) => tab.id === queryTabId)
    expect(queryTab?.label).toBe('Original')
  })
})

describe('useWorkspaceStore — reorderWorkspaceTab', () => {
  it('reorders movable tabs while keeping pinned tabs fixed', () => {
    useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID, false)
    useWorkspaceStore.getState().openProcessListTab(TEST_CONNECTION_ID)
    const firstQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    const secondQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q2')
    const thirdQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q3')

    useWorkspaceStore.getState().reorderWorkspaceTab(TEST_CONNECTION_ID, thirdQueryTabId, 0)

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    expect(tabs[0].type).toBe('history')
    expect(tabs[1].type).toBe('processlist')
    expect(tabs.slice(PINNED_TAB_COUNT).map((tab) => tab.id)).toEqual([
      thirdQueryTabId,
      firstQueryTabId,
      secondQueryTabId,
    ])
    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(
      thirdQueryTabId
    )
  })

  it('ignores pinned tab reorder requests', () => {
    useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID, false)
    useWorkspaceStore.getState().openProcessListTab(TEST_CONNECTION_ID)
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    const before = useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].map((tab) => tab.id)
    const historyId = useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].find((tab) => tab.type === 'history')?.id

    if (!historyId) {
      throw new Error('Expected history tab id')
    }

    useWorkspaceStore
      .getState()
      .reorderWorkspaceTab(TEST_CONNECTION_ID, historyId, PAST_PINNED_TABS_INDEX)
    const after = useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].map((tab) => tab.id)
    expect(after).toEqual(before)
  })

  it('preserves AI tab state after rename and reorder', () => {
    const firstQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    const secondQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q2')

    useAiStore.setState({
      tabs: {
        [firstQueryTabId]: makeAiTabState({
          messages: [{ id: 'm1', role: 'user', content: 'hello', timestamp: 1 }],
          isPanelOpen: true,
        }),
      },
    })

    useWorkspaceStore.getState().renameQueryTab(TEST_CONNECTION_ID, firstQueryTabId, 'Renamed Q1')
    useWorkspaceStore
      .getState()
      .reorderWorkspaceTab(TEST_CONNECTION_ID, firstQueryTabId, PAST_PINNED_TABS_INDEX)

    expect(useAiStore.getState().tabs[firstQueryTabId]?.messages).toEqual([
      { id: 'm1', role: 'user', content: 'hello', timestamp: 1 },
    ])
    expect(useAiStore.getState().tabs[firstQueryTabId]?.isPanelOpen).toBe(true)
    expect(useAiStore.getState().tabs[secondQueryTabId]).toBeUndefined()
  })

  it('keeps scoped table-data children grouped with their parent query tab in bottom-panel mode', () => {
    setBottomPanelEnabled(true)
    const firstQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'users', label: 'users' }))
    const secondQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q2')
    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'orders', label: 'orders' }))

    useWorkspaceStore.getState().reorderWorkspaceTab(TEST_CONNECTION_ID, secondQueryTabId, 0)

    const currentTabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const secondTableTab = requireDefined(
      currentTabs.find(
        (tab) => tab.type === 'table-data' && tab.parentQueryTabId === secondQueryTabId
      ),
      'second scoped table tab'
    )
    const firstTableTab = requireDefined(
      currentTabs.find(
        (tab) => tab.type === 'table-data' && tab.parentQueryTabId === firstQueryTabId
      ),
      'first scoped table tab'
    )

    expect(currentTabs.map((tab) => tab.id)).toEqual([
      secondQueryTabId,
      secondTableTab.id,
      firstQueryTabId,
      firstTableTab.id,
    ])
  })
})

describe('useWorkspaceStore — closeTab', () => {
  it('removes the tab', () => {
    useWorkspaceStore.getState().openTab(makeTab())
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, tabId)

    const state = useWorkspaceStore.getState()
    expect(state.tabsByConnection[TEST_CONNECTION_ID]).toEqual([])
    expect(state.activeTabByConnection[TEST_CONNECTION_ID]).toBeNull()
  })

  it('activates adjacent tab when closing active tab', () => {
    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'a', label: 'a' }))
    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'b', label: 'b' }))
    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'c', label: 'c' }))

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, tabs[2].id)

    const state = useWorkspaceStore.getState()
    expect(state.activeTabByConnection[TEST_CONNECTION_ID]).toBe(tabs[1].id)
  })

  it('keeps focus in the same stack when closing an active query in mixed flat order', () => {
    const queryOneId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'users', label: 'users' }))
    const queryTwoId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 2')

    useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, queryOneId)
    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, queryOneId)

    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(queryTwoId)
  })

  it('runs activation lifecycle for the tab revealed by closeTab', async () => {
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
    const queryTabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    useQueryStore.setState({
      tabs: {
        [queryTabId]: makeQueryTabState({
          results: [
            resultWith({
              resultStatus: 'success',
              view: {
                slot: {
                  connectionId: TEST_CONNECTION_ID,
                  queryId: 'query-restore-on-close',
                  viewRowCount: 1,
                },
                residency: {
                  rows: {
                    status: 'evicted',
                    isActive: false,
                    inactiveSince: BACKGROUND_INACTIVE_SINCE,
                  },
                },
              },
            }),
          ],
        }),
      },
    })
    ipc.override('touch_results', () => ({ status: 'available' }))
    ipc.override('fetch_result_window', () => ({
      offset: 0,
      rows: RESTORED_QUERY_ROWS,
      baseIndices: [0],
      viewRowCount: 1,
      viewVersion: 0,
    }))

    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'users', label: 'users' }))
    const tableTabId = requireDefined(
      useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID].find((tab) => tab.type === 'table-data'),
      'table-data tab'
    ).id
    useTableDataStore.setState({
      tabs: {
        [tableTabId]: makeTableDataTabState(),
      },
    })

    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, tableTabId)

    await vi.waitFor(() => {
      expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(
        queryTabId
      )
      expect(useQueryStore.getState().tabs[queryTabId].results[0].view.residency.rows).toEqual({
        status: 'resident',
        isActive: true,
        inactiveSince: null,
      })
      expect(rowsOf(queryTabId)).toEqual(RESTORED_QUERY_ROWS)
    })
  })

  it('closeTab with dirty table-designer tab calls requestNavigationAction instead of closing', () => {
    useWorkspaceStore.getState().openTab(makeDesignerTab())
    const designerTabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    const requestNavigationAction = vi.spyOn(
      useTableDesignerStore.getState(),
      'requestNavigationAction'
    )

    useTableDesignerStore.getState().initTab(designerTabId, {
      mode: 'alter',
      connectionId: TEST_CONNECTION_ID,
      databaseName: 'mydb',
      objectName: 'users',
    })
    useTableDesignerStore.setState((state) => ({
      tabs: {
        ...state.tabs,
        [designerTabId]: {
          ...state.tabs[designerTabId],
          isDirty: true,
        },
      },
    }))

    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, designerTabId)

    expect(requestNavigationAction).toHaveBeenCalledExactlyOnceWith(
      designerTabId,
      expect.any(Function)
    )
    expect(tabSummaries(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID])).toEqual(
      [{ type: 'table-designer', label: 'users' }]
    )
  })

  it('closeTab with dirty object-editor tab calls requestNavigationAction instead of closing', () => {
    useWorkspaceStore.getState().openTab(makeObjectEditorTab())
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    const requestNavigationAction = vi.spyOn(
      useObjectEditorStore.getState(),
      'requestNavigationAction'
    )

    useObjectEditorStore.setState({
      tabs: {
        [tabId]: {
          connectionId: TEST_CONNECTION_ID,
          database: 'mydb',
          objectName: 'my_proc',
          objectType: 'procedure',
          mode: 'alter',
          content: 'modified',
          originalContent: 'original',
          isLoading: false,
          isSaving: false,
          error: null,
          pendingNavigationAction: null,
          savedObjectName: null,
        },
      },
    })

    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, tabId)

    expect(requestNavigationAction).toHaveBeenCalledExactlyOnceWith(tabId, expect.any(Function))
    expect(tabSummaries(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID])).toEqual(
      [{ type: 'object-editor', label: 'Stored Procedure: my_proc' }]
    )
  })

  it('closeTab on clean object-editor tab closes immediately', () => {
    useWorkspaceStore.getState().openTab(makeObjectEditorTab())
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    const cleanupSpy = vi.spyOn(useObjectEditorStore.getState(), 'cleanupTab')

    useObjectEditorStore.setState({
      tabs: {
        [tabId]: {
          connectionId: TEST_CONNECTION_ID,
          database: 'mydb',
          objectName: 'my_proc',
          objectType: 'procedure',
          mode: 'alter',
          content: 'same',
          originalContent: 'same',
          isLoading: false,
          isSaving: false,
          error: null,
          pendingNavigationAction: null,
          savedObjectName: null,
        },
      },
    })

    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, tabId)

    expect(cleanupSpy).toHaveBeenCalledWith(tabId)
    expect(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]).toEqual([])
  })

  it('cascade-closes clean scoped table-data tabs when closing a query tab', () => {
    setBottomPanelEnabled(true)
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)
    useWorkspaceStore.getState().openTab(makeTab())
    const tableTabId = useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].find((tab) => tab.type === 'table-data')?.id
    const cleanupSpy = vi.spyOn(useTableDataStore.getState(), 'cleanupTab')

    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, queryTabId)

    expect(useWorkspaceStore.getState().pendingCascadeClose).toBeNull()
    expect(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]).toEqual([])
    expect(cleanupSpy).toHaveBeenCalledExactlyOnceWith(tableTabId)
  })

  it('opens a single discard-only cascade dialog for dirty query/table scoped tabs', () => {
    setBottomPanelEnabled(true)
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)
    useWorkspaceStore.getState().openTab(makeTab())
    const tableTabId = useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].find((tab) => tab.type === 'table-data')?.id

    if (!tableTabId) {
      throw new Error('Expected table-data tab')
    }

    useQueryStore.setState({
      tabs: {
        [queryTabId]: {
          ...useQueryStore.getState().getTabState(queryTabId),
          connectionId: TEST_CONNECTION_ID,
          results: [
            resultWith({
              view: {
                edit: {
                  state: {
                    rowKey: {},
                    originalValues: {},
                    currentValues: {},
                    modifiedColumns: new Set(['name']),
                    isNewRow: false,
                  },
                },
              },
            }),
          ],
        },
      },
    })
    useTableDataStore.setState({
      tabs: {
        [tableTabId]: dirtyTableTabState(),
      },
    })

    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, queryTabId)

    const pending = useWorkspaceStore.getState().pendingCascadeClose
    expect(pending).not.toBeNull()
    expect(pending?.queryResultItems).toEqual(['Result 1'])
    expect(pending?.tableDataItems).toEqual(['users'])
    expect(tabSummaries(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID])).toEqual(
      [
        { type: 'query-editor', label: 'Query 1' },
        { type: 'table-data', label: 'users' },
      ]
    )
  })

  it('keeps tabs open when the cascade close is cancelled', () => {
    setBottomPanelEnabled(true)
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)
    useWorkspaceStore.getState().openTab(makeTab())
    const tableTabId = useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].find((tab) => tab.type === 'table-data')?.id

    if (!tableTabId) {
      throw new Error('Expected table-data tab')
    }

    useTableDataStore.setState({
      tabs: {
        [tableTabId]: dirtyTableTabState(),
      },
    })

    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, queryTabId)
    useWorkspaceStore.getState().pendingCascadeClose?.onCancel()

    expect(useWorkspaceStore.getState().pendingCascadeClose).toBeNull()
    expect(tabSummaries(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID])).toEqual(
      [
        { type: 'query-editor', label: 'Query 1' },
        { type: 'table-data', label: 'users' },
      ]
    )
  })
})

describe('useWorkspaceStore — closeTabsByDatabase', () => {
  it('closes all tabs for a database', () => {
    useWorkspaceStore
      .getState()
      .openTab(makeTab({ databaseName: 'db1', objectName: 'a', label: 'a' }))
    useWorkspaceStore
      .getState()
      .openTab(makeTab({ databaseName: 'db1', objectName: 'b', label: 'b' }))
    useWorkspaceStore
      .getState()
      .openTab(makeTab({ databaseName: 'db2', objectName: 'c', label: 'c' }))

    useWorkspaceStore.getState().closeTabsByDatabase(TEST_CONNECTION_ID, 'db1')

    const state = useWorkspaceStore.getState()
    expect(tabSummaries(state.tabsByConnection[TEST_CONNECTION_ID])).toEqual([
      { type: 'table-data', label: 'c' },
    ])
    expect(
      requireTabOfType(state.tabsByConnection[TEST_CONNECTION_ID][0], 'table-data').databaseName
    ).toBe('db2')
  })

  it('closes object-editor tabs for a database', () => {
    useWorkspaceStore
      .getState()
      .openTab(makeObjectEditorTab({ databaseName: 'db1', objectName: 'proc1' }))
    const closedTabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    useWorkspaceStore
      .getState()
      .openTab(makeObjectEditorTab({ databaseName: 'db2', objectName: 'proc2' }))

    const cleanupSpy = vi.fn()
    const originalCleanup = useObjectEditorStore.getState().cleanupTab
    useObjectEditorStore.setState({
      cleanupTab: (...args: Parameters<typeof originalCleanup>) => {
        cleanupSpy(...args)
        originalCleanup(...args)
      },
    })

    useWorkspaceStore.getState().closeTabsByDatabase(TEST_CONNECTION_ID, 'db1')

    const state = useWorkspaceStore.getState()
    expect(tabSummaries(state.tabsByConnection[TEST_CONNECTION_ID])).toEqual([
      { type: 'object-editor', label: 'Stored Procedure: my_proc' },
    ])
    expect(
      requireTabOfType(state.tabsByConnection[TEST_CONNECTION_ID][0], 'object-editor').databaseName
    ).toBe('db2')
    expect(cleanupSpy).toHaveBeenCalledExactlyOnceWith(closedTabId)
  })

  it('keeps focus in the same stack when closing the active database tab in mixed flat order', () => {
    useWorkspaceStore
      .getState()
      .openTab(makeSchemaTab({ databaseName: 'db1', objectName: 'users', label: 'users schema' }))
    const schemaOneId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
    useWorkspaceStore
      .getState()
      .openTab(makeSchemaTab({ databaseName: 'db2', objectName: 'orders', label: 'orders schema' }))
    const schemaTwoId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][2].id

    useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, schemaOneId)
    useWorkspaceStore.getState().closeTabsByDatabase(TEST_CONNECTION_ID, 'db1')

    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(schemaTwoId)
  })
})

describe('useWorkspaceStore — closeTabsByObject', () => {
  it('closes tabs for a specific object', () => {
    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'users', label: 'users data' }))
    useWorkspaceStore
      .getState()
      .openTab(makeSchemaTab({ objectName: 'users', label: 'users info' }))
    useWorkspaceStore
      .getState()
      .openTab(makeDesignerTab({ objectName: 'users', label: 'users designer' }))
    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'orders', label: 'orders' }))

    useWorkspaceStore
      .getState()
      .closeTabsByObject(TEST_CONNECTION_ID, { databaseName: 'mydb', objectName: 'users' })

    const state = useWorkspaceStore.getState()
    expect(tabSummaries(state.tabsByConnection[TEST_CONNECTION_ID])).toEqual([
      { type: 'table-data', label: 'orders' },
    ])
    expect(
      requireTabOfType(state.tabsByConnection[TEST_CONNECTION_ID][0], 'table-data').objectName
    ).toBe('orders')
  })

  it('closes object-editor tabs without objectType arg (backward compat)', () => {
    useWorkspaceStore.getState().openTab(
      makeObjectEditorTab({
        objectName: 'my_proc',
        objectType: 'procedure',
        label: 'Proc: my_proc',
      })
    )
    useWorkspaceStore.getState().openTab(
      makeObjectEditorTab({
        objectName: 'my_proc',
        objectType: 'function',
        label: 'Func: my_proc',
      })
    )
    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'orders', label: 'orders' }))

    useWorkspaceStore
      .getState()
      .closeTabsByObject(TEST_CONNECTION_ID, { databaseName: 'mydb', objectName: 'my_proc' })

    const state = useWorkspaceStore.getState()
    // Both object-editor tabs should be closed
    expect(tabSummaries(state.tabsByConnection[TEST_CONNECTION_ID])).toEqual([
      { type: 'table-data', label: 'orders' },
    ])
    expect(
      requireTabOfType(state.tabsByConnection[TEST_CONNECTION_ID][0], 'table-data').objectName
    ).toBe('orders')
  })

  it("closeTabsByObject with objectType='procedure' does NOT close table-data tabs for same-named table", () => {
    // A table-data tab for a table named "orders"
    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'orders', label: 'orders data' }))
    // A table-designer tab for that same table
    useWorkspaceStore
      .getState()
      .openTab(makeDesignerTab({ objectName: 'orders', label: 'orders designer' }))
    // An object-editor tab for a procedure also named "orders"
    useWorkspaceStore.getState().openTab(
      makeObjectEditorTab({
        objectName: 'orders',
        objectType: 'procedure',
        label: 'Proc: orders',
      })
    )

    // Dropping the procedure named "orders" should NOT touch the table tabs
    useWorkspaceStore.getState().closeTabsByObject(TEST_CONNECTION_ID, {
      databaseName: 'mydb',
      objectName: 'orders',
      objectType: 'procedure',
    })

    const state = useWorkspaceStore.getState()
    // table-data and table-designer tabs should survive
    expect(tabSummaries(state.tabsByConnection[TEST_CONNECTION_ID])).toEqual([
      { type: 'table-data', label: 'orders data' },
      { type: 'table-designer', label: 'orders designer' },
    ])
    const types = state.tabsByConnection[TEST_CONNECTION_ID].map((tab) => tab.type)
    expect(types).toContain('table-data')
    expect(types).toContain('table-designer')
    // The procedure object-editor tab should be gone
    expect(types).not.toContain('object-editor')
  })

  it('closeTabsByObject with 4th objectType arg closes only matching-type object-editor tabs', () => {
    useWorkspaceStore.getState().openTab(
      makeObjectEditorTab({
        objectName: 'my_obj',
        objectType: 'procedure',
        label: 'Proc: my_obj',
      })
    )
    useWorkspaceStore.getState().openTab(
      makeObjectEditorTab({
        objectName: 'my_obj',
        objectType: 'function',
        label: 'Func: my_obj',
      })
    )

    useWorkspaceStore.getState().closeTabsByObject(TEST_CONNECTION_ID, {
      databaseName: 'mydb',
      objectName: 'my_obj',
      objectType: 'procedure',
    })

    const state = useWorkspaceStore.getState()
    expect(tabSummaries(state.tabsByConnection[TEST_CONNECTION_ID])).toEqual([
      { type: 'object-editor', label: 'Func: my_obj' },
    ])
    expect(
      requireTabOfType(state.tabsByConnection[TEST_CONNECTION_ID][0], 'object-editor').objectType
    ).toBe('function')
  })

  it('keeps focus in the same stack when closing the active object tab in mixed flat order', () => {
    useWorkspaceStore
      .getState()
      .openTab(makeSchemaTab({ objectName: 'users', label: 'users schema' }))
    const schemaOneId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
    useWorkspaceStore
      .getState()
      .openTab(makeSchemaTab({ objectName: 'orders', label: 'orders schema' }))
    const schemaTwoId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][2].id

    useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, schemaOneId)
    useWorkspaceStore
      .getState()
      .closeTabsByObject(TEST_CONNECTION_ID, { databaseName: 'mydb', objectName: 'users' })

    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(schemaTwoId)
  })

  it('falls back the active scoped bottom-panel table tab to results when bulk removal closes it', () => {
    setBottomPanelEnabled(true)
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
    useQueryStore.setState({
      tabs: {
        [queryTabId]: makeQueryTabState({
          connectionId: TEST_CONNECTION_ID,
          activeBottomPanelItem: { type: 'result' },
        }),
      },
    })

    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'users', label: 'users' }))

    const tableTabId = useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].find(
        (tab): tab is TableDataTab =>
          tab.type === 'table-data' && tab.parentQueryTabId === queryTabId
      )?.id

    expect(tableTabId).toBeTruthy()
    expect(useQueryStore.getState().getTabState(queryTabId).activeBottomPanelItem).toEqual({
      type: 'table-data',
      tabId: tableTabId,
    })

    useWorkspaceStore
      .getState()
      .closeTabsByObject(TEST_CONNECTION_ID, { databaseName: 'mydb', objectName: 'users' })

    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(queryTabId)
    expect(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]).toEqual([
      expect.objectContaining({ id: queryTabId, type: 'query-editor' }),
    ])
    expect(useQueryStore.getState().getTabState(queryTabId).activeBottomPanelItem).toEqual({
      type: 'result',
    })
  })
})

describe('useWorkspaceStore — updateTabDatabase', () => {
  it('renames database in tab identifiers', () => {
    useWorkspaceStore.getState().openTab(makeTab({ databaseName: 'olddb', label: 'olddb.users' }))
    useWorkspaceStore.getState().updateTabDatabase(TEST_CONNECTION_ID, 'olddb', 'newdb')

    const state = useWorkspaceStore.getState()
    const tabs = state.tabsByConnection[TEST_CONNECTION_ID]
    expect(requireTabOfType(tabs[0], 'table-data').databaseName).toBe('newdb')
    expect(tabs[0].label).toBe('users')
  })
})

describe('useWorkspaceStore — updateTabObject', () => {
  it('renames object in tab identifiers', () => {
    useWorkspaceStore
      .getState()
      .openTab(makeTab({ objectName: 'old_table', label: 'mydb.old_table' }))
    useWorkspaceStore.getState().updateTabObject(TEST_CONNECTION_ID, {
      databaseName: 'mydb',
      oldObjectName: 'old_table',
      newObjectName: 'new_table',
    })

    const state = useWorkspaceStore.getState()
    const tabs = state.tabsByConnection[TEST_CONNECTION_ID]
    expect(requireTabOfType(tabs[0], 'table-data').objectName).toBe('new_table')
    expect(tabs[0].label).toBe('new_table')
  })
})

describe('useWorkspaceStore — table-data tab label should only show object name', () => {
  it('updateTabObject sets label to only objectName for table-data tabs', () => {
    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'old_table', label: 'old_table' }))
    useWorkspaceStore.getState().updateTabObject(TEST_CONNECTION_ID, {
      databaseName: 'mydb',
      oldObjectName: 'old_table',
      newObjectName: 'new_table',
    })

    const state = useWorkspaceStore.getState()
    const tabs = state.tabsByConnection[TEST_CONNECTION_ID]
    expect(tabs[0].label).toBe('new_table')
  })

  it('updateTabDatabase sets label to only objectName for table-data tabs', () => {
    useWorkspaceStore.getState().openTab(makeTab({ databaseName: 'olddb', label: 'users' }))
    useWorkspaceStore.getState().updateTabDatabase(TEST_CONNECTION_ID, 'olddb', 'newdb')

    const state = useWorkspaceStore.getState()
    const tabs = state.tabsByConnection[TEST_CONNECTION_ID]
    expect(tabs[0].label).toBe('users')
  })
})

describe('useWorkspaceStore — updateTableDesignerTab', () => {
  it('updateTableDesignerTab updates mode and objectName on a table-designer tab', () => {
    useWorkspaceStore.getState().openTab(makeDesignerTab())
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    useWorkspaceStore.getState().updateTableDesignerTab(tabId, {
      mode: 'create',
      objectName: 'accounts',
    })

    const tab = requireTabOfType(
      useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0],
      'table-designer'
    )
    expect(tab.mode).toBe('create')
    expect(tab.objectName).toBe('accounts')
    expect(tab.label).toBe('accounts')
  })

  it('updateTableDesignerTab does not affect non-designer tabs', () => {
    useWorkspaceStore.getState().openTab(makeTab())
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    useWorkspaceStore.getState().updateTableDesignerTab(tabId, {
      mode: 'create',
      objectName: 'accounts',
    })

    const tab = requireTabOfType(
      useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0],
      'table-data'
    )
    expect(tab.objectName).toBe('users')
    expect(tab.label).toBe('users')
  })
})

describe('useWorkspaceStore — updateObjectEditorTab', () => {
  it('updates objectName, mode, and label on an object-editor tab', () => {
    useWorkspaceStore.getState().openTab(makeObjectEditorTab())
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    useWorkspaceStore.getState().updateObjectEditorTab(tabId, {
      objectName: 'renamed_proc',
      mode: 'alter',
      label: 'Stored Procedure: renamed_proc',
    })

    const tab = requireTabOfType(
      useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0],
      'object-editor'
    )
    expect(tab.objectName).toBe('renamed_proc')
    expect(tab.mode).toBe('alter')
    expect(tab.label).toBe('Stored Procedure: renamed_proc')
  })

  it('does not affect non-object-editor tabs', () => {
    useWorkspaceStore.getState().openTab(makeTab())
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    useWorkspaceStore.getState().updateObjectEditorTab(tabId, {
      objectName: 'renamed',
      label: 'renamed',
    })

    const tab = requireTabOfType(
      useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0],
      'table-data'
    )
    expect(tab.objectName).toBe('users')
    expect(tab.label).toBe('users')
  })

  it('preserves existing label if no label in partial', () => {
    useWorkspaceStore.getState().openTab(makeObjectEditorTab())
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    useWorkspaceStore.getState().updateObjectEditorTab(tabId, {
      mode: 'alter',
    })

    const tab = requireTabOfType(
      useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0],
      'object-editor'
    )
    expect(tab.mode).toBe('alter')
    expect(tab.label).toBe('Stored Procedure: my_proc')
  })
})

describe('useWorkspaceStore — forceCloseTab', () => {
  it('forceCloseTab calls tableDesignerStore.cleanupTab', () => {
    useWorkspaceStore.getState().openTab(makeDesignerTab())
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    const cleanupSpy = vi.spyOn(useTableDesignerStore.getState(), 'cleanupTab')

    useWorkspaceStore.getState().forceCloseTab(TEST_CONNECTION_ID, tabId)

    expect(cleanupSpy).toHaveBeenCalledWith(tabId)
  })

  it('forceCloseTab calls objectEditorStore.cleanupTab for object-editor tabs', () => {
    useWorkspaceStore.getState().openTab(makeObjectEditorTab())
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    const cleanupSpy = vi.spyOn(useObjectEditorStore.getState(), 'cleanupTab')

    useWorkspaceStore.getState().forceCloseTab(TEST_CONNECTION_ID, tabId)

    expect(cleanupSpy).toHaveBeenCalledWith(tabId)
    expect(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]).toEqual([])
  })

  it('runs activation lifecycle for the tab revealed by forceCloseTab', async () => {
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
    const queryTabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    useQueryStore.setState({
      tabs: {
        [queryTabId]: makeQueryTabState({
          results: [
            resultWith({
              resultStatus: 'success',
              view: {
                slot: {
                  connectionId: TEST_CONNECTION_ID,
                  queryId: 'query-restore-on-force-close',
                  viewRowCount: 1,
                },
                residency: {
                  rows: {
                    status: 'evicted',
                    isActive: false,
                    inactiveSince: 456,
                  },
                },
              },
            }),
          ],
        }),
      },
    })
    ipc.override('touch_results', () => ({ status: 'available' }))
    ipc.override('fetch_result_window', () => ({
      offset: 0,
      rows: VISIBLE_SESSION_RESTORED_ROWS,
      baseIndices: [0],
      viewRowCount: 1,
      viewVersion: 0,
    }))

    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'users', label: 'users' }))
    const tableTabId = requireDefined(
      useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID].find((tab) => tab.type === 'table-data'),
      'table-data tab'
    ).id
    useTableDataStore.setState({
      tabs: {
        [tableTabId]: makeTableDataTabState(),
      },
    })

    useWorkspaceStore.getState().forceCloseTab(TEST_CONNECTION_ID, tableTabId)

    await vi.waitFor(() => {
      expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(
        queryTabId
      )
      expect(useQueryStore.getState().tabs[queryTabId].results[0].view.residency.rows).toEqual({
        status: 'resident',
        isActive: true,
        inactiveSince: null,
      })
      expect(rowsOf(queryTabId)).toEqual(VISIBLE_SESSION_RESTORED_ROWS)
    })
  })

  it('keeps focus in the same stack when force-closing an active query in mixed flat order', () => {
    const queryOneId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'users', label: 'users' }))
    const queryTwoId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 2')

    useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, queryOneId)
    useWorkspaceStore.getState().forceCloseTab(TEST_CONNECTION_ID, queryOneId)

    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(queryTwoId)
  })
})

describe('useWorkspaceStore — clearConnectionTabs', () => {
  it('clearConnectionTabs calls tableDesignerStore.cleanupTab for designer tabs', () => {
    useWorkspaceStore.getState().openTab(makeDesignerTab())
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    const cleanupSpy = vi.spyOn(useTableDesignerStore.getState(), 'cleanupTab')

    useWorkspaceStore.getState().clearConnectionTabs(TEST_CONNECTION_ID)

    expect(cleanupSpy).toHaveBeenCalledWith(tabId)
  })

  it('clearConnectionTabs calls objectEditorStore.cleanupTab for object-editor tabs', () => {
    useWorkspaceStore.getState().openTab(makeObjectEditorTab())
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    const cleanupSpy = vi.spyOn(useObjectEditorStore.getState(), 'cleanupTab')

    useWorkspaceStore.getState().clearConnectionTabs(TEST_CONNECTION_ID)

    expect(cleanupSpy).toHaveBeenCalledWith(tabId)
    expect(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]).toBeUndefined()
  })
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

    // Simulate user discarding result 0 (clears its editState and calls pendingNavigationAction)
    useQueryStore.getState().discardCurrentRow(activeQuerySurfaceRef(tabId))
    // Fire the pending action (simulates what confirmNavigation does)
    const firstAction = getActiveResult(useQueryStore.getState().tabs[tabId]).view.prompts
      .pendingNavigation
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        [tabId]: { ...prev.tabs[tabId], pendingNavigationAction: null },
      },
    }))
    firstAction?.()

    // Now the loop should have found result 2 as the next dirty result
    queryTab = useQueryStore.getState().tabs[tabId]
    // Tab should STILL be open (result 2 is still dirty)
    expect(tabSummaries(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID])).toEqual(
      [{ type: 'query-editor', label: 'Query 1' }]
    )
    expect(queryTab?.activeResultIndex).toBe(NEXT_DIRTY_RESULT_INDEX)
    expect(getActiveResult(queryTab).view.prompts.pendingNavigation).not.toBeNull()

    // Simulate user discarding result 2
    useQueryStore.getState().discardCurrentRow(activeQuerySurfaceRef(tabId))
    const secondAction = getActiveResult(useQueryStore.getState().tabs[tabId]).view.prompts
      .pendingNavigation
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        [tabId]: { ...prev.tabs[tabId], pendingNavigationAction: null },
      },
    }))
    secondAction?.()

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

// ---------------------------------------------------------------------------
// AI store cleanup integration
// ---------------------------------------------------------------------------

describe('useWorkspaceStore — AI store cleanup', () => {
  beforeEach(() => {
    ipc.override('evict_results', () => null)
  })

  it('closeTab on query-editor tab cleans up AI store state', () => {
    const tabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

    // Set up AI state for the tab
    useAiStore.setState({
      tabs: {
        [tabId]: makeAiTabState({
          messages: [{ id: '1', role: 'user', content: 'hello', timestamp: 1 }],
          isPanelOpen: true,
        }),
      },
    })

    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, tabId)

    // AI state should be cleaned up
    expect(useAiStore.getState().tabs[tabId]).toBeUndefined()
  })

  it('forceCloseTab cleans up AI store state', () => {
    const tabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

    useAiStore.setState({
      tabs: {
        [tabId]: makeAiTabState(),
      },
    })

    useWorkspaceStore.getState().forceCloseTab(TEST_CONNECTION_ID, tabId)

    expect(useAiStore.getState().tabs[tabId]).toBeUndefined()
  })

  it('clearConnectionTabs cleans up AI store state for all tabs', () => {
    const tabId1 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)
    const tabId2 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

    useAiStore.setState({
      tabs: {
        [tabId1]: makeAiTabState({ isPanelOpen: true }),
        [tabId2]: makeAiTabState(),
      },
    })

    useWorkspaceStore.getState().clearConnectionTabs(TEST_CONNECTION_ID)

    expect(useAiStore.getState().tabs[tabId1]).toBeUndefined()
    expect(useAiStore.getState().tabs[tabId2]).toBeUndefined()
  })

  it('closeTabsByDatabase cleans up AI store state for affected tabs', () => {
    useWorkspaceStore
      .getState()
      .openTab(makeTab({ databaseName: 'db1', objectName: 'a', label: 'a' }))
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    useAiStore.setState({
      tabs: {
        [tabId]: makeAiTabState(),
      },
    })

    useWorkspaceStore.getState().closeTabsByDatabase(TEST_CONNECTION_ID, 'db1')

    expect(useAiStore.getState().tabs[tabId]).toBeUndefined()
  })

  it('closeTabsByObject cleans up AI store state for affected tabs', () => {
    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'users', label: 'users data' }))
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    useAiStore.setState({
      tabs: {
        [tabId]: makeAiTabState(),
      },
    })

    useWorkspaceStore
      .getState()
      .closeTabsByObject(TEST_CONNECTION_ID, { databaseName: 'mydb', objectName: 'users' })

    expect(useAiStore.getState().tabs[tabId]).toBeUndefined()
  })

  it('tracks runtime stack recency for non-pinned top-level tabs only', () => {
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')

    useWorkspaceStore.getState().openTab(makeSchemaTab({ objectName: 'orders', label: 'orders' }))
    const schemaTabId = useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].find((tab) => tab.type === 'schema-info')?.id

    useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID)

    expect(useWorkspaceStore.getState().stackRecencyByConnection[TEST_CONNECTION_ID]).toEqual({
      queries: queryTabId,
      schema: schemaTabId,
    })
  })

  it('cleans up stale stack recency when tabs close or connection state clears', () => {
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
    expect(useWorkspaceStore.getState().stackRecencyByConnection[TEST_CONNECTION_ID]).toEqual({
      queries: queryTabId,
    })

    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, queryTabId)
    expect(useWorkspaceStore.getState().stackRecencyByConnection[TEST_CONNECTION_ID]).toEqual({})

    useWorkspaceStore.getState().openTab(makeSchemaTab())
    const schemaTabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    expect(useWorkspaceStore.getState().stackRecencyByConnection[TEST_CONNECTION_ID]).toEqual({
      schema: schemaTabId,
    })

    useWorkspaceStore.getState().clearConnectionTabs(TEST_CONNECTION_ID)
    expect(
      useWorkspaceStore.getState().stackRecencyByConnection[TEST_CONNECTION_ID]
    ).toBeUndefined()
  })

  it('remaps table stack recency when scope normalization removes a scoped duplicate', () => {
    useWorkspaceStore.getState().openTab(makeTab())
    const standaloneTabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    setBottomPanelEnabled(true)
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
    useWorkspaceStore.getState().openTab(makeTab())

    setBottomPanelEnabled(false)
    useWorkspaceStore.getState().normalizeTableDataTabScopes()

    expect(useWorkspaceStore.getState().stackRecencyByConnection[TEST_CONNECTION_ID]).toMatchObject(
      {
        tables: standaloneTabId,
      }
    )
  })
})

describe('useWorkspaceStore — max tabs per group', () => {
  function setMaxTabsPerGroup(limit: number) {
    useSettingsStore.setState((state) => ({
      settings: { ...state.settings, 'results.maxTabsPerGroup': String(limit) },
    }))
  }

  function tabIds(): string[] {
    return useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID].map((tab) => tab.id)
  }

  function openSchemaTabs(...names: string[]): string[] {
    return names.map((objectName) => {
      useWorkspaceStore
        .getState()
        .openTab(makeSchemaTab({ objectName: objectName, label: objectName }))
      return requireActiveTabId(TEST_CONNECTION_ID)
    })
  }

  it('keeps every tab when the limit is unlimited', () => {
    openSchemaTabs('a', 'b', 'c', 'd')

    expect(tabSummaries(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID])).toEqual(
      [
        { type: 'schema-info', label: 'a' },
        { type: 'schema-info', label: 'b' },
        { type: 'schema-info', label: 'c' },
        { type: 'schema-info', label: 'd' },
      ]
    )
  })

  it('closes the least recently used tab of the group when the limit is exceeded', () => {
    setMaxTabsPerGroup(TWO_TABS_PER_GROUP)
    const [firstTabId, secondTabId] = openSchemaTabs('a', 'b')
    useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, firstTabId)

    const [thirdTabId] = openSchemaTabs('c')

    expect(tabIds()).toEqual([firstTabId, thirdTabId])
    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(thirdTabId)
    expect(tabIds()).not.toContain(secondTabId)
  })

  it('only counts tabs in the same group', () => {
    setMaxTabsPerGroup(1)
    const [schemaTab] = openSchemaTabs('a')
    useWorkspaceStore.getState().openTab(makeDesignerTab())

    expect(tabIds()).toContain(schemaTab)
    expect(tabSummaries(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID])).toEqual(
      [
        { type: 'schema-info', label: 'a' },
        { type: 'table-designer', label: 'users' },
      ]
    )
  })

  it('does not close a tab when re-activating an existing one', () => {
    setMaxTabsPerGroup(TWO_TABS_PER_GROUP)
    const [firstTabId, secondTabId] = openSchemaTabs('a', 'b')
    openSchemaTabs('a')

    expect(tabIds()).toEqual([firstTabId, secondTabId])
  })

  it('never limits query tabs', () => {
    setMaxTabsPerGroup(1)
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

    expect(tabSummaries(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID])).toEqual(
      [
        { type: 'query-editor', label: 'Query 1' },
        { type: 'query-editor', label: 'Query 2' },
        { type: 'query-editor', label: 'Query 3' },
      ]
    )
  })

  it('skips designer tabs with unsaved changes', () => {
    setMaxTabsPerGroup(TWO_TABS_PER_GROUP)
    useWorkspaceStore.getState().openTab(makeDesignerTab({ objectName: 'a' }))
    const dirty = tabIds()[0]
    useWorkspaceStore.getState().openTab(makeDesignerTab({ objectName: 'b' }))
    const clean = tabIds()[1]
    useTableDesignerStore.getState().initTab(dirty, {
      mode: 'alter',
      connectionId: TEST_CONNECTION_ID,
      databaseName: 'mydb',
      objectName: 'a',
    })
    useTableDesignerStore.setState((state) => ({
      tabs: { ...state.tabs, [dirty]: { ...state.tabs[dirty], isDirty: true } },
    }))

    useWorkspaceStore.getState().openTab(makeDesignerTab({ objectName: 'c' }))

    expect(tabIds()).toContain(dirty)
    expect(tabIds()).not.toContain(clean)
    expect(tabSummaries(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID])).toEqual(
      [
        { type: 'table-designer', label: 'users' },
        { type: 'table-designer', label: 'users' },
      ]
    )
  })

  it('skips object-editor tabs with unsaved changes and stays over the limit when all are dirty', () => {
    setMaxTabsPerGroup(1)
    useWorkspaceStore.getState().openTab(makeObjectEditorTab({ objectName: 'p1' }))
    const dirty = tabIds()[0]
    useObjectEditorStore.setState({
      tabs: {
        [dirty]: {
          connectionId: TEST_CONNECTION_ID,
          database: 'mydb',
          objectName: 'p1',
          objectType: 'procedure',
          mode: 'alter',
          content: 'modified',
          originalContent: 'original',
          isLoading: false,
          isSaving: false,
          error: null,
          pendingNavigationAction: null,
          savedObjectName: null,
        },
      },
    })

    useWorkspaceStore.getState().openTab(makeObjectEditorTab({ objectName: 'p2' }))

    expect(tabIds()).toContain(dirty)
    expect(tabSummaries(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID])).toEqual(
      [
        { type: 'object-editor', label: 'Stored Procedure: my_proc' },
        { type: 'object-editor', label: 'Stored Procedure: my_proc' },
      ]
    )
  })

  it('skips table-data tabs with unsaved edits', () => {
    setMaxTabsPerGroup(1)
    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'users' }))
    const dirty = tabIds()[0]
    useTableDataStore.setState({
      tabs: {
        [dirty]: dirtyTableTabState(),
      },
    })

    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'orders', label: 'orders' }))

    expect(tabIds()).toContain(dirty)
    expect(tabSummaries(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID])).toEqual(
      [
        { type: 'table-data', label: 'users' },
        { type: 'table-data', label: 'orders' },
      ]
    )
  })

  it('does not limit table-data tabs scoped to a query tab in bottom-panel mode', () => {
    setBottomPanelEnabled(true)
    setMaxTabsPerGroup(1)
    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'users' }))
    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'orders', label: 'orders' }))

    const tableTabs = useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].filter((tab) => tab.type === 'table-data')
    expect(tabSummaries(tableTabs)).toEqual([
      { type: 'table-data', label: 'users' },
      { type: 'table-data', label: 'orders' },
    ])
  })
})

describe('process list tabs', () => {
  const CONN = TEST_CONNECTION_ID

  beforeEach(() => {
    resetWorkspaceStore()
    useAiStore.setState({ tabs: {} })
  })

  describe('openProcessListTab', () => {
    it('creates a processlist tab', () => {
      useWorkspaceStore.getState().openProcessListTab(CONN)
      const tabs = useWorkspaceStore.getState().tabsByConnection[CONN]
      expect(tabSummaries(tabs)).toEqual([{ type: 'processlist', label: 'Process list' }])
      expect(tabs[0].type).toBe('processlist')
      expect(tabs[0].label).toBe('Process list')
      expect(tabs[0].id).toBe(`processlist-${CONN}`)
    })

    it('is singleton — does not create duplicate', () => {
      useWorkspaceStore.getState().openProcessListTab(CONN)
      useWorkspaceStore.getState().openProcessListTab(CONN)
      const tabs = useWorkspaceStore.getState().tabsByConnection[CONN]
      expect(tabSummaries(tabs)).toEqual([{ type: 'processlist', label: 'Process list' }])
    })

    it('inserts after history tab', () => {
      useWorkspaceStore.getState().openHistoryTab(CONN, false)
      useWorkspaceStore.getState().openProcessListTab(CONN)
      const tabs = useWorkspaceStore.getState().tabsByConnection[CONN]
      expect(tabSummaries(tabs)).toEqual([
        { type: 'history', label: 'History' },
        { type: 'processlist', label: 'Process list' },
      ])
      expect(tabs[0].type).toBe('history')
      expect(tabs[1].type).toBe('processlist')
    })

    it('inserts at position 0 when no history tab', () => {
      // Add a query tab first
      useWorkspaceStore.getState().openQueryTab(CONN)
      useWorkspaceStore.getState().openProcessListTab(CONN)
      const tabs = useWorkspaceStore.getState().tabsByConnection[CONN]
      expect(tabs[0].type).toBe('processlist')
      expect(tabs[1].type).toBe('query-editor')
    })
  })

  describe('closeTab guards for processlist', () => {
    it('closeTab does not close processlist tab', () => {
      useWorkspaceStore.getState().openProcessListTab(CONN)
      const tabId = useWorkspaceStore.getState().tabsByConnection[CONN][0].id
      useWorkspaceStore.getState().closeTab(CONN, tabId)
      expect(tabSummaries(useWorkspaceStore.getState().tabsByConnection[CONN])).toEqual([
        { type: 'processlist', label: 'Process list' },
      ])
    })

    it('forceCloseTab does not close processlist tab', () => {
      useWorkspaceStore.getState().openProcessListTab(CONN)
      const tabId = useWorkspaceStore.getState().tabsByConnection[CONN][0].id
      useWorkspaceStore.getState().forceCloseTab(CONN, tabId)
      expect(tabSummaries(useWorkspaceStore.getState().tabsByConnection[CONN])).toEqual([
        { type: 'processlist', label: 'Process list' },
      ])
    })
  })
})
