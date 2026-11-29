import { beforeEach, describe, expect, it } from 'vitest'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { requireTabOfType } from '../../helpers/workspace-test-utils'
import { requireDefined } from '../../helpers/assertion-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { useQueryStore } from '../../../stores/query-store'
import { ipc } from '../../ipc-mock'
import type { TableDataTab } from '../../../types/schema'
import {
  setUpWorkspaceStoreTest,
  tabSummaries,
  setBottomPanelEnabled,
  makeTab,
  makeSchemaTab,
  makeDesignerTab,
  makeObjectEditorTab,
  makeQueryTabState,
} from './test-helpers'

beforeEach(() => {
  setUpWorkspaceStoreTest()
})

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
