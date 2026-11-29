import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, act, waitFor } from '@testing-library/react'
import { AppLayout } from '../../../../components/layout/AppLayout'
import { useConnectionStore } from '../../../../stores/connection-store'
import { useShortcutStore } from '../../../../stores/shortcut-store'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { useQueryStore } from '../../../../stores/query-store'
import { type ObjectEditorStore } from '../../../../stores/object-editor-store'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import { queryTab } from '../../../helpers/workspace-tab-fixtures'
import { setUpAppLayoutTest, setActiveQueryEditorTab, setObjectEditorTab } from './test-helpers'
import type { WorkspaceStore, QueryStore } from './test-helpers'

beforeEach(() => {
  setUpAppLayoutTest()
})

describe('AppLayout', () => {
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
