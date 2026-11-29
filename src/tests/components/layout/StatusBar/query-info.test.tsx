import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import { StatusBar } from '../../../../components/layout/StatusBar'
import { useConnectionStore } from '../../../../stores/connection-store'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { seedActiveWorkspaceTab } from '../../../helpers/workspace-test-utils'
import { useQueryStore } from '../../../../stores/query-store'
import { useThemeStore } from '../../../../stores/theme-store'
import { makeTabState } from '../../../helpers/query-test-utils'
import { makeActiveConnection } from '../../../helpers/connection-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import { queryTab, schemaInfoTab } from '../../../helpers/workspace-tab-fixtures'
import { setUpStatusBarTest, cleanUpStatusBarTest } from './test-helpers'

beforeEach(() => {
  setUpStatusBarTest()
})
afterEach(async () => {
  await cleanUpStatusBarTest()
})

describe('StatusBar', () => {
  describe('query info', () => {
    const successQueryState = makeTabState({
      content: 'SELECT * FROM users',
      status: 'success',
      view: { slot: { totalRows: 42, viewRowCount: 42, queryId: 'q1' } },
      executionTimeMs: 12,
      totalTimeMs: 150,
    })

    function setupQueryEditorTab() {
      const conn = makeActiveConnection()
      useConnectionStore.setState({
        activeConnections: { [TEST_CONNECTION_ID]: conn },
        activeTabId: TEST_CONNECTION_ID,
      })
      seedActiveWorkspaceTab(queryTab(TEST_TAB_ID, 'Query 1'))
    }

    it('renders the query-info cluster identically in light and dark themes', () => {
      setupQueryEditorTab()
      useQueryStore.setState({ tabs: { [TEST_TAB_ID]: successQueryState } })

      useThemeStore.setState({ resolvedTheme: 'dark' })
      const { unmount } = render(<StatusBar />)
      const darkInfo = screen.getByTestId('query-info').textContent
      unmount()

      useThemeStore.setState({ resolvedTheme: 'light' })
      render(<StatusBar />)
      const lightInfo = screen.getByTestId('query-info').textContent

      expect(lightInfo).toBe(darkInfo)
      expect(screen.getByTestId('query-rows')).toHaveTextContent(/^42 rows$/)
      expect(screen.getByTestId('query-time')).toHaveTextContent('Exec 12 ms')
      expect(screen.getByTestId('query-total-time')).toHaveTextContent('Total 150 ms')
    })

    it('shows the truncated string with a warning icon, outside the polite live region', () => {
      setupQueryEditorTab()
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: makeTabState({
            status: 'success',
            view: { slot: { totalRows: 100000, viewRowCount: 100000, queryId: 'q1' } },
            truncated: true,
            executionTimeMs: 42,
            totalTimeMs: 51,
          }),
        },
      })
      render(<StatusBar />)
      const rows = screen.getByTestId('query-rows')
      expect(rows).toHaveTextContent(/^100,000\+ rows · truncated$/)
      expect(screen.getByTestId('query-rows-truncated-icon')).toBeInTheDocument()
      expect(screen.getByTestId('query-info').closest('[aria-live]')).toBeNull()
      // Exec and Total keep their labels and their order after the row count.
      const items = Array.from(screen.getByTestId('query-info').children).map((child) =>
        child.getAttribute('data-testid')
      )
      expect(items).toEqual(['query-rows', 'query-time', 'query-total-time'])
      expect(screen.getByTestId('query-time')).toHaveTextContent('Exec 42 ms')
    })

    it('shows the filtered and auto-limit strings from the shared formatter', () => {
      setupQueryEditorTab()
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: makeTabState({
            status: 'success',
            view: {
              slot: { totalRows: 12340, viewRowCount: 2340, queryId: 'q1' },
              spec: { filters: [{ column: 'id', operator: '>', value: '1' }] },
            },
          }),
        },
      })
      const { unmount } = render(<StatusBar />)
      expect(screen.getByTestId('query-rows')).toHaveTextContent('2,340 of 12,340 rows')
      expect(screen.queryByTestId('query-rows-truncated-icon')).not.toBeInTheDocument()
      unmount()

      act(() => {
        useQueryStore.setState({
          tabs: {
            [TEST_TAB_ID]: makeTabState({
              status: 'success',
              view: { slot: { totalRows: 1000, viewRowCount: 1000, queryId: 'q1' } },
              autoLimitApplied: true,
              appliedRowLimit: 1000,
            }),
          },
        })
      })
      render(<StatusBar />)
      expect(screen.getByTestId('query-rows')).toHaveTextContent(
        '1,000 rows · 1,000-row limit applied'
      )
    })

    it('does not show query info when active tab is not query-editor', () => {
      const conn = makeActiveConnection()
      useConnectionStore.setState({
        activeConnections: { [TEST_CONNECTION_ID]: conn },
        activeTabId: TEST_CONNECTION_ID,
      })
      seedActiveWorkspaceTab(
        schemaInfoTab(TEST_TAB_ID, {
          label: 'mydb.users',
          databaseName: 'mydb',
          objectName: 'users',
        })
      )

      render(<StatusBar />)
      expect(screen.queryByTestId('query-info')).not.toBeInTheDocument()
    })

    it('does not show query info while the query is idle, running or failed', () => {
      setupQueryEditorTab()
      const statuses = ['idle', 'running', 'error'] as const

      render(<StatusBar />)

      statuses.forEach((status) => {
        act(() => {
          useQueryStore.setState({
            tabs: {
              [TEST_TAB_ID]: makeTabState({
                content: 'SELECT * FROM users',
                status: status,
                errorMessage: 'Syntax error near...',
              }),
            },
          })
        })
        expect(screen.queryByTestId('query-info')).not.toBeInTheDocument()
      })
    })

    it('shows running indicator when query status is running', () => {
      setupQueryEditorTab()
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: makeTabState({
            content: 'SELECT * FROM users',
            status: 'running',
            executionStartedAt: Date.now(),
          }),
        },
      })

      render(<StatusBar />)
      expect(screen.getByTestId('query-running-info')).toBeInTheDocument()
      expect(screen.getByText('Running...')).toBeInTheDocument()
      // Ensure query info is NOT shown simultaneously
      expect(screen.queryByTestId('query-info')).not.toBeInTheDocument()
    })

    it('does not show running indicator when query status is success', () => {
      setupQueryEditorTab()
      useQueryStore.setState({ tabs: { [TEST_TAB_ID]: successQueryState } })

      render(<StatusBar />)
      expect(screen.queryByTestId('query-running-info')).not.toBeInTheDocument()
      expect(screen.getByTestId('query-info')).toBeInTheDocument()
    })

    it('does not show running indicator when active tab is not query-editor', () => {
      const conn = makeActiveConnection()
      useConnectionStore.setState({
        activeConnections: { [TEST_CONNECTION_ID]: conn },
        activeTabId: TEST_CONNECTION_ID,
      })
      seedActiveWorkspaceTab(
        schemaInfoTab(TEST_TAB_ID, {
          label: 'mydb.users',
          databaseName: 'mydb',
          objectName: 'users',
        })
      )
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: makeTabState({
            content: 'SELECT * FROM users',
            status: 'running',
            executionStartedAt: Date.now(),
          }),
        },
      })

      render(<StatusBar />)
      expect(screen.queryByTestId('query-running-info')).not.toBeInTheDocument()
    })

    it('does not show query info when no workspace tab exists', () => {
      const conn = makeActiveConnection()
      useConnectionStore.setState({
        activeConnections: { [TEST_CONNECTION_ID]: conn },
        activeTabId: TEST_CONNECTION_ID,
      })
      // No workspace tabs at all
      useWorkspaceStore.setState({
        tabsByConnection: {},
        activeTabByConnection: {},
      })

      render(<StatusBar />)
      expect(screen.queryByTestId('query-info')).not.toBeInTheDocument()
    })
  })
})
