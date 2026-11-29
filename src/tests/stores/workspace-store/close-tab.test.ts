import { resultWith } from '../../helpers/query-store-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { rowsOf } from '../../helpers/query-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { useTableDataStore } from '../../../stores/table-data-store'
import { useTableDesignerStore } from '../../../stores/table-designer-store'
import { useObjectEditorStore } from '../../../stores/object-editor-store'
import { useQueryStore } from '../../../stores/query-store'
import { BACKGROUND_INACTIVE_SINCE, RESTORED_QUERY_ROWS } from './store.fixtures'
import {
  setUpWorkspaceStoreTest,
  tabSummaries,
  setBottomPanelEnabled,
  makeTab,
  makeDesignerTab,
  makeObjectEditorTab,
  dirtyTableTabState,
  seedEvictedQueryBehindTableTab,
} from './test-helpers'

beforeEach(() => {
  setUpWorkspaceStoreTest()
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
    const { queryTabId, tableTabId } = seedEvictedQueryBehindTableTab({
      queryId: 'query-restore-on-close',
      inactiveSince: BACKGROUND_INACTIVE_SINCE,
      restoredRows: RESTORED_QUERY_ROWS,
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
