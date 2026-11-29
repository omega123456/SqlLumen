import { beforeEach, describe, expect, it } from 'vitest'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { requireActiveTabId } from '../../helpers/workspace-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { useTableDataStore } from '../../../stores/table-data-store'
import { useTableDesignerStore } from '../../../stores/table-designer-store'
import { useObjectEditorStore } from '../../../stores/object-editor-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { TWO_TABS_PER_GROUP } from './store.fixtures'
import {
  setUpWorkspaceStoreTest,
  tabSummaries,
  setBottomPanelEnabled,
  makeTab,
  makeSchemaTab,
  makeDesignerTab,
  makeObjectEditorTab,
  dirtyTableTabState,
} from './test-helpers'

beforeEach(() => {
  setUpWorkspaceStoreTest()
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
