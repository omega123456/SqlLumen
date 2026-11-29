import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, act, waitFor } from '@testing-library/react'
import { AppLayout } from '../../../components/layout/AppLayout'
import { useConnectionStore } from '../../../stores/connection-store'
import { useShortcutStore } from '../../../stores/shortcut-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { resetWorkspaceStore, seedActiveWorkspaceTab } from '../../helpers/workspace-test-utils'
import { useQueryStore, type TabQueryState } from '../../../stores/query-store'
import {
  useObjectEditorStore,
  type ObjectEditorStore,
  type ObjectEditorTabState,
} from '../../../stores/object-editor-store'

type WorkspaceStore = ReturnType<typeof useWorkspaceStore.getState>
type QueryStore = ReturnType<typeof useQueryStore.getState>
import { useCommandPaletteStore } from '../../../stores/command-palette-store'
import { useCommandPaletteRecentsStore } from '../../../stores/command-palette-recents-store'
import { makeNodeId, useSchemaStore } from '../../../stores/schema-store'
import {
  markSessionRestoreSettled,
  resetConnectionStore,
} from '../../helpers/connection-test-utils'
import { connectionStateWith } from '../../helpers/schema-tree-fixtures'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import { objectEditorTab, queryTab, schemaInfoTab } from '../../helpers/workspace-tab-fixtures'
import { useSessionRestoreStore } from '../../../stores/session-restore-store'

beforeEach(() => {
  resetConnectionStore()
  useSessionRestoreStore.setState({ isRestoring: false, hasRestoreSettled: false })
  useCommandPaletteStore.setState({ isOpen: false })
  useCommandPaletteRecentsStore.setState({
    recentsByProfile: {},
    isInitialized: false,
    initializeFromBackend: vi.fn(() => Promise.resolve()),
  })
  useShortcutStore.getState()._actions = {}
  resetWorkspaceStore()
})

describe('AppLayout', () => {
  function setActiveQueryEditorTab(tabStateOverrides: Partial<TabQueryState> = {}) {
    seedActiveWorkspaceTab(queryTab(TEST_TAB_ID, 'Q1'))

    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: {
          ...useQueryStore.getState().getTabState(TEST_TAB_ID),
          content: 'SELECT 1;\nSELECT 2;',
          selectedText: '',
          cursorPosition: { lineNumber: 1, column: 1 },
          tabStatus: 'idle',
          results: [],
          ...tabStateOverrides,
        },
      },
    })
  }

  function setObjectEditorTab(
    overrides: Partial<ObjectEditorTabState>,
    saveBodyMock: ObjectEditorStore['saveBody']
  ): void {
    seedActiveWorkspaceTab(
      objectEditorTab(TEST_TAB_ID, {
        label: 'myview',
        databaseName: 'test',
        objectName: 'myview',
      })
    )
    useObjectEditorStore.setState({
      tabs: {
        [TEST_TAB_ID]: {
          connectionId: TEST_CONNECTION_ID,
          database: 'test',
          objectName: 'myview',
          objectType: 'view',
          mode: 'alter',
          content: '',
          originalContent: '',
          isLoading: false,
          isSaving: false,
          error: null,
          pendingNavigationAction: null,
          savedObjectName: null,
          ...overrides,
        },
      },
      saveBody: saveBodyMock,
    })
  }

  it('shows the status bar, the tab strip and the connections page once restore settles', async () => {
    markSessionRestoreSettled()
    render(<AppLayout />)
    expect(screen.getByText('Ready')).toBeInTheDocument()
    expect(screen.getByTestId('theme-toggle')).toBeInTheDocument()
    expect(screen.getByLabelText('Show connections')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Connections' })).toBeInTheDocument()
  })

  describe('shortcut action registrations', () => {
    it('registers command-palette alongside the existing shortcut actions on mount', () => {
      render(<AppLayout />)
      const actions = useShortcutStore.getState()._actions
      expect(actions['execute-query']).toBeTypeOf('function')
      expect(actions['execute-all']).toBeTypeOf('function')
      expect(actions['execute-all-copy-path']).toBeTypeOf('function')
      expect(actions['format-query']).toBeTypeOf('function')
      expect(actions['command-palette']).toBeTypeOf('function')
      expect(actions['command-palette-table']).toBeTypeOf('function')
      expect(actions['save-file']).toBeTypeOf('function')
      expect(actions['new-query-tab']).toBeTypeOf('function')
      expect(actions['close-tab']).toBeTypeOf('function')
      expect(actions['settings']).toBeTypeOf('function')
      expect(actions['reveal-in-object-browser']).toBeTypeOf('function')
    })

    it('unregisters all actions on unmount', () => {
      const { unmount } = render(<AppLayout />)
      unmount()
      const actions = useShortcutStore.getState()._actions
      expect(actions['execute-query']).toBeUndefined()
      expect(actions['execute-all']).toBeUndefined()
      expect(actions['format-query']).toBeUndefined()
      expect(actions['command-palette']).toBeUndefined()
      expect(actions['command-palette-table']).toBeUndefined()
      expect(actions['save-file']).toBeUndefined()
      expect(actions['new-query-tab']).toBeUndefined()
      expect(actions['close-tab']).toBeUndefined()
      expect(actions['settings']).toBeUndefined()
      expect(actions['reveal-in-object-browser']).toBeUndefined()
    })

    it('initializes command palette recents on mount', async () => {
      const initializeFromBackend = vi.fn(() => Promise.resolve())
      useCommandPaletteRecentsStore.setState({ initializeFromBackend })

      render(<AppLayout />)

      await waitFor(() => {
        expect(initializeFromBackend).toHaveBeenCalledExactlyOnceWith()
      })
    })
  })

  describe('reveal-in-object-browser action', () => {
    function seedTree() {
      const dbId = makeNodeId('database', 'mydb', 'mydb')
      const catId = makeNodeId('category', 'mydb', 'view')
      const viewId = makeNodeId('view', 'mydb', 'v_orders')
      useSchemaStore.setState({
        revealRequest: null,
        connectionStates: {
          [TEST_CONNECTION_ID]: connectionStateWith({
            nodes: {
              [dbId]: {
                id: dbId,
                label: 'mydb',
                type: 'database',
                parentId: null,
                hasChildren: true,
                isLoaded: true,
              },
              [catId]: {
                id: catId,
                label: 'Views',
                type: 'category',
                parentId: dbId,
                hasChildren: true,
                isLoaded: true,
              },
              [viewId]: {
                id: viewId,
                label: 'v_orders',
                type: 'view',
                parentId: catId,
                hasChildren: false,
                isLoaded: true,
              },
            },
            childIdsByParentId: { __root__: [dbId], [dbId]: [catId], [catId]: [viewId] },
          }),
        },
      })
      return viewId
    }

    it("reveals the active tab's object", async () => {
      const viewId = seedTree()
      seedActiveWorkspaceTab(
        objectEditorTab(TEST_TAB_ID, {
          label: 'v_orders',
          databaseName: 'mydb',
          objectName: 'v_orders',
        })
      )
      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('reveal-in-object-browser')
      })

      await waitFor(() => expect(useSchemaStore.getState().revealRequest?.nodeId).toBe(viewId))
    })

    it('does nothing on a query editor tab', async () => {
      seedTree()
      setActiveQueryEditorTab()
      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('reveal-in-object-browser')
      })

      await waitFor(() => expect(useSchemaStore.getState().revealRequest).toBeNull())
    })
  })

  it('mounts the command palette shell and toggles it via the registered action', async () => {
    render(<AppLayout />)

    act(() => {
      useShortcutStore.getState().dispatchAction('command-palette')
    })
    expect(await screen.findByTestId('command-palette')).toBeInTheDocument()

    act(() => {
      useShortcutStore.getState().dispatchAction('command-palette')
    })
    await waitFor(() => {
      expect(screen.queryByTestId('command-palette')).not.toBeInTheDocument()
    })
  })

  it('opens the command palette in table scope via the table action', async () => {
    render(<AppLayout />)

    act(() => {
      useShortcutStore.getState().dispatchAction('command-palette-table')
    })
    expect(await screen.findByTestId('command-palette')).toBeInTheDocument()
    expect(useCommandPaletteStore.getState().scopeToTable).toBe(true)

    act(() => {
      useShortcutStore.getState().dispatchAction('command-palette-table')
    })
    await waitFor(() => {
      expect(screen.queryByTestId('command-palette')).not.toBeInTheDocument()
    })
  })

  describe('execute-query action', () => {
    it('does nothing when there is no active connection', () => {
      render(<AppLayout />)
      const executeQuery = vi.fn<QueryStore['executeQuery']>()
      useQueryStore.setState({ executeQuery })

      act(() => {
        useShortcutStore.getState().dispatchAction('execute-query')
      })

      expect(executeQuery).not.toHaveBeenCalled()
    })

    it('does nothing when active tab is not a query-editor', () => {
      seedActiveWorkspaceTab(
        schemaInfoTab(TEST_TAB_ID, {
          label: 'Schema',
          databaseName: 'test',
        })
      )

      render(<AppLayout />)
      const executeQuery = vi.fn<QueryStore['executeQuery']>()
      useQueryStore.setState({ executeQuery })

      act(() => {
        useShortcutStore.getState().dispatchAction('execute-query')
      })

      expect(executeQuery).not.toHaveBeenCalled()
    })

    it('executes the query at cursor position for a query-editor tab', () => {
      const executeQueryMock = vi.fn<QueryStore['executeQuery']>()
      const requestNavigationActionMock = vi.fn<QueryStore['requestTabNavigation']>(
        (_tabId, action) => action()
      )
      setActiveQueryEditorTab({ cursorPosition: { lineNumber: 1, column: 1 } })
      useQueryStore.setState({
        executeQuery: executeQueryMock,
        executeCallQuery: vi.fn<QueryStore['executeCallQuery']>(),
        requestTabNavigation: requestNavigationActionMock,
      })

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('execute-query')
      })

      expect(requestNavigationActionMock).toHaveBeenCalledWith(TEST_TAB_ID, expect.any(Function))
      expect(executeQueryMock).toHaveBeenCalledWith(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT 1')
    })

    it('executes selected text when F9 has a selection', () => {
      const executeQueryMock = vi.fn<QueryStore['executeQuery']>()
      const requestNavigationActionMock = vi.fn<QueryStore['requestTabNavigation']>(
        (_tabId, action) => action()
      )
      setActiveQueryEditorTab({
        selectedText: 'ECT 1',
        cursorPosition: { lineNumber: 2, column: 1 },
      })
      useQueryStore.setState({
        executeQuery: executeQueryMock,
        executeCallQuery: vi.fn<QueryStore['executeCallQuery']>(),
        requestTabNavigation: requestNavigationActionMock,
      })

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('execute-query')
      })

      expect(requestNavigationActionMock).toHaveBeenCalledWith(TEST_TAB_ID, expect.any(Function))
      expect(executeQueryMock).toHaveBeenCalledWith(TEST_CONNECTION_ID, TEST_TAB_ID, 'ECT 1')
    })

    it('does not fall back to the statement at cursor when the selection is whitespace only', () => {
      const executeQueryMock = vi.fn<QueryStore['executeQuery']>()
      const requestNavigationActionMock = vi.fn<QueryStore['requestTabNavigation']>(
        (_tabId, action) => action()
      )
      setActiveQueryEditorTab({ selectedText: '   ', cursorPosition: { lineNumber: 2, column: 1 } })
      useQueryStore.setState({
        executeQuery: executeQueryMock,
        executeCallQuery: vi.fn<QueryStore['executeCallQuery']>(),
        requestTabNavigation: requestNavigationActionMock,
      })

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('execute-query')
      })

      expect(requestNavigationActionMock).not.toHaveBeenCalled()
      expect(executeQueryMock).not.toHaveBeenCalled()
    })

    it('uses executeCallQuery for selected CALL text', () => {
      const executeCallQueryMock = vi.fn<QueryStore['executeCallQuery']>()
      const requestNavigationActionMock = vi.fn<QueryStore['requestTabNavigation']>(
        (_tabId, action) => action()
      )
      setActiveQueryEditorTab({
        content: 'SELECT 1;\nCALL my_proc();',
        selectedText: 'CALL my_proc()',
      })
      useQueryStore.setState({
        executeQuery: vi.fn<QueryStore['executeQuery']>(),
        executeCallQuery: executeCallQueryMock,
        requestTabNavigation: requestNavigationActionMock,
      })

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('execute-query')
      })

      expect(executeCallQueryMock).toHaveBeenCalledWith(
        TEST_CONNECTION_ID,
        TEST_TAB_ID,
        'CALL my_proc()'
      )
    })

    it('uses executeMultiQuery when the selection contains multiple statements', () => {
      const executeMultiQueryMock = vi.fn<QueryStore['executeMultiQuery']>()
      const requestNavigationActionMock = vi.fn<QueryStore['requestTabNavigation']>(
        (_tabId, action) => action()
      )
      setActiveQueryEditorTab({
        selectedText: 'SELECT 1;\nSELECT 2;',
        cursorPosition: { lineNumber: 1, column: 1 },
      })
      useQueryStore.setState({
        executeQuery: vi.fn<QueryStore['executeQuery']>(),
        executeCallQuery: vi.fn<QueryStore['executeCallQuery']>(),
        executeMultiQuery: executeMultiQueryMock,
        requestTabNavigation: requestNavigationActionMock,
      })

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('execute-query')
      })

      expect(executeMultiQueryMock).toHaveBeenCalledWith(TEST_CONNECTION_ID, TEST_TAB_ID, [
        'SELECT 1',
        'SELECT 2',
      ])
    })

    it('does not execute when tab status is running', () => {
      const executeQueryMock = vi.fn<QueryStore['executeQuery']>()
      setActiveQueryEditorTab({
        content: 'SELECT 1',
        cursorPosition: { lineNumber: 1, column: 1 },
        tabStatus: 'running',
      })
      useQueryStore.setState({
        executeQuery: executeQueryMock,
        requestTabNavigation: vi.fn<QueryStore['requestTabNavigation']>(),
      })

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('execute-query')
      })

      expect(executeQueryMock).not.toHaveBeenCalled()
    })

    it('does not execute when content is empty', () => {
      const executeQueryMock = vi.fn<QueryStore['executeQuery']>()
      setActiveQueryEditorTab({
        content: '   ',
        cursorPosition: { lineNumber: 1, column: 1 },
        tabStatus: 'idle',
      })
      useQueryStore.setState({
        executeQuery: executeQueryMock,
        requestTabNavigation: vi.fn<QueryStore['requestTabNavigation']>(),
      })

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('execute-query')
      })

      expect(executeQueryMock).not.toHaveBeenCalled()
    })

    it('uses executeCallQuery for CALL statements', () => {
      const executeCallQueryMock = vi.fn<QueryStore['executeCallQuery']>()
      const requestNavigationActionMock = vi.fn<QueryStore['requestTabNavigation']>(
        (_tabId, action) => action()
      )
      setActiveQueryEditorTab({
        content: 'CALL my_proc()',
        cursorPosition: { lineNumber: 1, column: 1 },
        tabStatus: 'idle',
      })
      useQueryStore.setState({
        executeQuery: vi.fn<QueryStore['executeQuery']>(),
        executeCallQuery: executeCallQueryMock,
        requestTabNavigation: requestNavigationActionMock,
      })

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('execute-query')
      })

      expect(executeCallQueryMock).toHaveBeenCalledWith(
        TEST_CONNECTION_ID,
        TEST_TAB_ID,
        'CALL my_proc()'
      )
    })
  })

  describe('execute-all action', () => {
    it('executes all statements via executeMultiQuery, or runs them and copies the result path', () => {
      const executeMultiQueryMock = vi.fn<QueryStore['executeMultiQuery']>()
      const executeAllAndCopyResultPathMock = vi.fn<QueryStore['executeAllAndCopyResultPath']>()
      const requestNavigationActionMock = vi.fn<QueryStore['requestTabNavigation']>(
        (_tabId, action) => action()
      )
      setActiveQueryEditorTab({
        content: 'SELECT 1;\nSELECT 2;',
        cursorPosition: { lineNumber: 1, column: 1 },
        tabStatus: 'idle',
      })
      useQueryStore.setState({
        executeMultiQuery: executeMultiQueryMock,
        executeAllAndCopyResultPath: executeAllAndCopyResultPathMock,
        requestTabNavigation: requestNavigationActionMock,
      })

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('execute-all')
      })

      expect(requestNavigationActionMock).toHaveBeenCalledWith(TEST_TAB_ID, expect.any(Function))
      expect(executeMultiQueryMock).toHaveBeenCalledWith(TEST_CONNECTION_ID, TEST_TAB_ID, [
        'SELECT 1',
        'SELECT 2',
      ])

      act(() => {
        useShortcutStore.getState().dispatchAction('execute-all-copy-path')
      })

      expect(executeAllAndCopyResultPathMock).toHaveBeenCalledWith({
        connectionId: TEST_CONNECTION_ID,
        tabId: TEST_TAB_ID,
        statements: ['SELECT 1', 'SELECT 2'],
      })
    })

    it('does nothing when content is empty', () => {
      const executeMultiQueryMock = vi.fn<QueryStore['executeMultiQuery']>()
      setActiveQueryEditorTab({
        content: '   ',
        tabStatus: 'idle',
      })
      useQueryStore.setState({
        executeMultiQuery: executeMultiQueryMock,
        requestTabNavigation: vi.fn<QueryStore['requestTabNavigation']>(),
      })

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('execute-all')
      })

      expect(executeMultiQueryMock).not.toHaveBeenCalled()
    })
  })

  describe('format-query action', () => {
    it('formats only the statement at cursor when no selection', () => {
      setActiveQueryEditorTab({
        content: 'select 1;\nselect 2;',
        selectedText: '',
        cursorPosition: { lineNumber: 1, column: 1 },
      })
      const setContentMock = vi.fn<QueryStore['setContent']>()
      useQueryStore.setState({ setContent: setContentMock })

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('format-query')
      })

      expect(setContentMock).toHaveBeenCalledExactlyOnceWith(TEST_TAB_ID, expect.any(String))
      const resultContent = setContentMock.mock.calls[0][1]
      // The first statement should be formatted but the second statement should remain unchanged
      expect(resultContent).toContain('select 2;')
      // The formatted first statement should end with a semicolon
      expect(resultContent.split('select 2;')[0].trimEnd()).toMatch(/;$/)
    })

    it('formats only the second statement when cursor is on line 2', () => {
      setActiveQueryEditorTab({
        content: 'select 1;\nselect 2;',
        selectedText: '',
        cursorPosition: { lineNumber: 2, column: 1 },
      })
      const setContentMock = vi.fn<QueryStore['setContent']>()
      useQueryStore.setState({ setContent: setContentMock })

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('format-query')
      })

      expect(setContentMock).toHaveBeenCalledExactlyOnceWith(TEST_TAB_ID, expect.any(String))
      const resultContent = setContentMock.mock.calls[0][1]
      // The first statement should remain unchanged
      expect(resultContent).toMatch(/^select 1;\n/)
    })

    it('formats only the selected text when selection is present (forward selection)', () => {
      // "select 1" is at offset 0-8; cursor at end means forward selection
      setActiveQueryEditorTab({
        content: 'select 1;\nselect 2;',
        selectedText: 'select 1',
        cursorPosition: { lineNumber: 1, column: 9 }, // end of "select 1"
      })
      const setContentMock = vi.fn<QueryStore['setContent']>()
      useQueryStore.setState({ setContent: setContentMock })

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('format-query')
      })

      expect(setContentMock).toHaveBeenCalledExactlyOnceWith(TEST_TAB_ID, expect.any(String))
      const resultContent = setContentMock.mock.calls[0][1]
      // The second statement should remain unchanged
      expect(resultContent).toContain('select 2;')
      // The formatted selected text should be different from the raw "select 1"
      expect(resultContent).not.toBe('select 1;\nselect 2;')
    })

    it('formats only the selected text when selection is present (backward selection)', () => {
      // "select 2" is at offset 10-18; cursor at start means backward selection
      setActiveQueryEditorTab({
        content: 'select 1;\nselect 2;',
        selectedText: 'select 2',
        cursorPosition: { lineNumber: 2, column: 1 }, // start of "select 2"
      })
      const setContentMock = vi.fn<QueryStore['setContent']>()
      useQueryStore.setState({ setContent: setContentMock })

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('format-query')
      })

      expect(setContentMock).toHaveBeenCalledExactlyOnceWith(TEST_TAB_ID, expect.any(String))
      const resultContent = setContentMock.mock.calls[0][1]
      // The first statement should remain unchanged
      expect(resultContent).toMatch(/^select 1;\n/)
    })

    it('formats the entire content when only a single statement exists', () => {
      setActiveQueryEditorTab({
        content: 'select 1',
        selectedText: '',
        cursorPosition: { lineNumber: 1, column: 1 },
      })
      const setContentMock = vi.fn<QueryStore['setContent']>()
      useQueryStore.setState({ setContent: setContentMock })

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('format-query')
      })

      expect(setContentMock).toHaveBeenCalledWith(TEST_TAB_ID, expect.stringContaining('select'))
    })

    it('does nothing when content is empty', () => {
      const setContentMock = vi.fn<QueryStore['setContent']>()
      setActiveQueryEditorTab({ content: '   ', tabStatus: 'idle' })
      useQueryStore.setState({ setContent: setContentMock })

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('format-query')
      })

      expect(setContentMock).not.toHaveBeenCalled()
    })

    it('does nothing when there is no active tab', () => {
      useConnectionStore.setState({ activeTabId: TEST_CONNECTION_ID })
      useWorkspaceStore.setState({
        tabsByConnection: { [TEST_CONNECTION_ID]: [] },
        activeTabByConnection: { [TEST_CONNECTION_ID]: null },
      })
      const setContentMock = vi.fn<QueryStore['setContent']>()
      useQueryStore.setState({ setContent: setContentMock })

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('format-query')
      })

      expect(setContentMock).not.toHaveBeenCalled()
    })
  })

  describe('save-file action', () => {
    it('calls saveBody for dirty object-editor tabs', () => {
      const saveBodyMock = vi.fn<ObjectEditorStore['saveBody']>(() => Promise.resolve())
      setObjectEditorTab(
        {
          content: 'CREATE VIEW myview AS SELECT 2',
          originalContent: 'CREATE VIEW myview AS SELECT 1',
        },
        saveBodyMock
      )

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('save-file')
      })

      expect(saveBodyMock).toHaveBeenCalledWith(TEST_TAB_ID)
    })

    it('does not call saveBody when content matches originalContent', () => {
      const saveBodyMock = vi.fn<ObjectEditorStore['saveBody']>(() => Promise.resolve())
      setObjectEditorTab(
        {
          content: 'same content',
          originalContent: 'same content',
        },
        saveBodyMock
      )

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('save-file')
      })

      expect(saveBodyMock).not.toHaveBeenCalled()
    })

    it('does not call saveBody when tab is already saving', () => {
      const saveBodyMock = vi.fn<ObjectEditorStore['saveBody']>(() => Promise.resolve())
      setObjectEditorTab(
        {
          content: 'changed',
          originalContent: 'original',
          isSaving: true,
        },
        saveBodyMock
      )

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('save-file')
      })

      expect(saveBodyMock).not.toHaveBeenCalled()
    })
  })

  describe('new-query-tab action', () => {
    it('opens a new query tab for the active connection', () => {
      useConnectionStore.setState({ activeTabId: TEST_CONNECTION_ID })
      const openQueryTabMock = vi.fn<WorkspaceStore['openQueryTab']>(() => 'tab-new')
      useWorkspaceStore.setState({
        tabsByConnection: { [TEST_CONNECTION_ID]: [] },
        activeTabByConnection: { [TEST_CONNECTION_ID]: null },
        openQueryTab: openQueryTabMock,
      })

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('new-query-tab')
      })

      expect(openQueryTabMock).toHaveBeenCalledWith(TEST_CONNECTION_ID)
    })

    it('does nothing when there is no active connection', () => {
      const openQueryTabMock = vi.fn<WorkspaceStore['openQueryTab']>(() => 'tab-new')
      useWorkspaceStore.setState({ openQueryTab: openQueryTabMock })

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('new-query-tab')
      })

      expect(openQueryTabMock).not.toHaveBeenCalled()
    })
  })

  describe('close-tab action', () => {
    it('closes the active tab for the active connection', () => {
      useConnectionStore.setState({ activeTabId: TEST_CONNECTION_ID })
      const closeTabMock = vi.fn<WorkspaceStore['closeTab']>()
      useWorkspaceStore.setState({
        tabsByConnection: {
          [TEST_CONNECTION_ID]: [queryTab(TEST_TAB_ID, 'Q1')],
        },
        activeTabByConnection: { [TEST_CONNECTION_ID]: TEST_TAB_ID },
        closeTab: closeTabMock,
      })

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('close-tab')
      })

      expect(closeTabMock).toHaveBeenCalledWith(TEST_CONNECTION_ID, TEST_TAB_ID)
    })

    it('does nothing when there is no active tab', () => {
      useConnectionStore.setState({ activeTabId: TEST_CONNECTION_ID })
      const closeTabMock = vi.fn<WorkspaceStore['closeTab']>()
      useWorkspaceStore.setState({
        tabsByConnection: { [TEST_CONNECTION_ID]: [] },
        activeTabByConnection: { [TEST_CONNECTION_ID]: null },
        closeTab: closeTabMock,
      })

      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('close-tab')
      })

      expect(closeTabMock).not.toHaveBeenCalled()
    })
  })

  describe('settings action', () => {
    it('opens the settings dialog', async () => {
      render(<AppLayout />)

      // Settings dialog should not be open initially
      expect(screen.queryByText('Settings')).not.toBeInTheDocument()

      act(() => {
        useShortcutStore.getState().dispatchAction('settings')
      })

      await waitFor(() => {
        // SettingsDialog renders with a heading
        expect(screen.getByRole('dialog')).toBeInTheDocument()
      })
    })
  })
})
