import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, act } from '@testing-library/react'
import { AppLayout } from '../../../../components/layout/AppLayout'
import { useShortcutStore } from '../../../../stores/shortcut-store'
import { seedActiveWorkspaceTab } from '../../../helpers/workspace-test-utils'
import { useQueryStore } from '../../../../stores/query-store'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import { schemaInfoTab } from '../../../helpers/workspace-tab-fixtures'
import { setUpAppLayoutTest, setActiveQueryEditorTab } from './test-helpers'
import type { QueryStore } from './test-helpers'
import { START_OF_SECOND_STATEMENT } from './AppLayout.fixtures'

beforeEach(() => {
  setUpAppLayoutTest()
})

describe('AppLayout', () => {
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
        cursorPosition: START_OF_SECOND_STATEMENT,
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
      setActiveQueryEditorTab({
        selectedText: '   ',
        cursorPosition: START_OF_SECOND_STATEMENT,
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
})
