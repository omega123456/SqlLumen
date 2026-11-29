import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { requireTabOfType } from '../../helpers/workspace-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { useObjectEditorStore } from '../../../stores/object-editor-store'
import { useQueryStore } from '../../../stores/query-store'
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
