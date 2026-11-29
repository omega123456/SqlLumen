import { resultWith } from '../../helpers/query-store-fixtures'
import { requireDefined } from '../../helpers/assertion-utils'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import { StatusBar } from '../../../components/layout/StatusBar'
import { useConnectionStore } from '../../../stores/connection-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import {
  resetWorkspaceStore,
  seedActiveWorkspaceTab,
  seedVisibleConnection,
} from '../../helpers/workspace-test-utils'
import { useQueryStore, activeQuerySurfaceRef } from '../../../stores/query-store'
import { useThemeStore } from '../../../stores/theme-store'
import { useSchemaIndexStore } from '../../../stores/schema-index-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { useUpdateStore } from '../../../stores/update-store'
import { tableSurfaceRef, useTableDataStore } from '../../../stores/table-data-store'
import { beginRowAction } from '../../../stores/data-view/row-action-progress'
import { readView, updateView } from '../../../stores/data-view/route-registry'
import userEvent from '@testing-library/user-event'
import { ipc } from '../../ipc-mock'
import type { TableDataTabState } from '../../../stores/table-data-store'
import type { TableDataTabPatch } from '../../../stores/table-data-store/table-data-tab-state'
import { makeTableColumnMeta } from '../../helpers/column-meta-fixtures'
import {
  ID_INT_COLUMNS,
  makeTabState,
  mergedTabStateOverrides,
  type MakeTabStateOverrides,
} from '../../helpers/query-test-utils'
import { makeTableDataTabState } from '../../helpers/table-data-test-utils'
import { makeActiveConnection, resetConnectionStore } from '../../helpers/connection-test-utils'
import { resetSettingsStore } from '../../helpers/settings-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import { queryTab, schemaInfoTab, tableTab } from '../../helpers/workspace-tab-fixtures'

const PENDING_WINDOW_START = 12000
const PENDING_WINDOW_END = 13000
const ANIMATION_FRAME_MS = 16
const READY_FLASH_EXPIRE_MS = 2501
const ERROR_FLASH_EXPIRE_MS = 3501

function setupActiveConnection() {
  const conn = makeActiveConnection()
  useConnectionStore.setState({
    activeConnections: { [TEST_CONNECTION_ID]: conn },
    activeTabId: TEST_CONNECTION_ID,
  })
}

function setupStandaloneTableTab() {
  setupActiveConnection()
  seedActiveWorkspaceTab(tableTab('table-1', { label: 'users', databaseName: 'mydb' }))
}

const STATUS_BAR_TABLE_COLUMNS = [
  makeTableColumnMeta({
    name: 'id',
    dataType: 'bigint',
    isPrimaryKey: true,
    isNullable: false,
    isAutoIncrement: true,
  }),
  makeTableColumnMeta({ name: 'name', dataType: 'varchar', isNullable: true }),
]

const STATUS_BAR_TABLE_ROW_COUNT = 3

function startVisibleTableCopy(onCancel: () => void) {
  const ref = tableSurfaceRef('table-1')
  act(() => {
    beginRowAction(ref, { verb: 'Copying', total: 5, onCancel: onCancel })
    const rowAction = requireDefined(readView(ref)?.rowAction, 'table rowAction')
    updateView(ref, { rowAction: { ...rowAction, done: 2, visible: true } })
  })
}

function makeStatusBarTableState(patch: TableDataTabPatch = {}): TableDataTabState {
  return makeTableDataTabState({
    ...patch,
    meta: { columns: STATUS_BAR_TABLE_COLUMNS, ...patch.meta },
    view: {
      ...patch.view,
      slot: { viewRowCount: STATUS_BAR_TABLE_ROW_COUNT, ...patch.view?.slot },
    },
  })
}

beforeEach(() => {
  resetConnectionStore()
  resetWorkspaceStore()
  useQueryStore.setState({ tabs: {} })
  useTableDataStore.setState({ tabs: {} })
  useSchemaIndexStore.setState({
    connections: {},
    profileToSessions: {},
    sessionToProfile: {},
  })
  resetSettingsStore({})
  useUpdateStore.setState({
    status: 'idle',
    availableVersion: null,
    downloadProgress: 0,
    errorMessage: null,
  })
})

afterEach(async () => {
  await act(async () => {})
})

describe('StatusBar', () => {
  it('renders the Ready status text when no connections', () => {
    render(<StatusBar />)
    expect(screen.getByText('Ready')).toBeInTheDocument()
  })

  it('shows update indicator in ready branch and opens updates settings on click', async () => {
    const user = userEvent.setup()
    useUpdateStore.setState({ status: 'available' })

    render(<StatusBar />)

    const indicator = screen.getByTestId('status-bar-update-indicator')
    expect(indicator).toBeInTheDocument()
    await user.click(indicator)

    expect(useSettingsStore.getState().isDialogOpen).toBe(true)
    expect(useSettingsStore.getState().dialogSection).toBe('updates')
  })

  it('shows the connection name, host:port, status, server version and update indicator for the active connection', () => {
    useUpdateStore.setState({ status: 'available' })
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: makeActiveConnection() },
      activeTabId: TEST_CONNECTION_ID,
    })

    render(<StatusBar />)

    expect(screen.queryByText('Ready')).not.toBeInTheDocument()
    expect(screen.getByText(/Test DB/)).toBeInTheDocument()
    expect(screen.getByText(/127\.0\.0\.1/)).toBeInTheDocument()
    expect(screen.getByText(/3306/)).toBeInTheDocument()
    expect(screen.getByText('Connected')).toBeInTheDocument()
    expect(screen.getByTestId('status-dot')).toHaveAttribute('aria-label', 'Status: connected')
    expect(screen.getByText('8.0.35')).toBeInTheDocument()
    expect(screen.getByTestId('status-bar-update-indicator')).toBeInTheDocument()
  })

  it('shows the status text for reconnecting and disconnected connections', () => {
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: makeActiveConnection({ status: 'reconnecting' }) },
      activeTabId: TEST_CONNECTION_ID,
    })

    render(<StatusBar />)
    expect(screen.getByText('Reconnecting...')).toBeInTheDocument()

    act(() => {
      useConnectionStore.setState({
        activeConnections: {
          [TEST_CONNECTION_ID]: makeActiveConnection({ status: 'disconnected' }),
        },
      })
    })
    expect(screen.getByText('Disconnected')).toBeInTheDocument()
  })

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

  describe('table data info', () => {
    it('shows the visible row count for an active standalone table-data grid tab', () => {
      setupActiveConnection()
      seedActiveWorkspaceTab(tableTab('table-1', { label: 'users', databaseName: 'mydb' }))
      useTableDataStore.setState({
        tabs: {
          'table-1': makeStatusBarTableState(),
        },
      })

      render(<StatusBar />)

      expect(screen.getByTestId('table-data-info')).toBeInTheDocument()
      expect(screen.getByTestId('table-data-rows')).toHaveTextContent('Rows 3')
      expect(screen.queryByTestId('query-info')).not.toBeInTheDocument()
    })

    it('shows the visible row count for an active bottom-panel table-data grid tab', async () => {
      const user = userEvent.setup()
      setupActiveConnection()
      useWorkspaceStore.setState({
        tabsByConnection: {
          [TEST_CONNECTION_ID]: [
            queryTab('query-1', 'Query 1'),
            tableTab('table-1', {
              label: 'users',
              databaseName: 'mydb',
              parentQueryTabId: 'query-1',
            }),
          ],
        },
        activeTabByConnection: { [TEST_CONNECTION_ID]: 'query-1' },
      })
      seedVisibleConnection(TEST_CONNECTION_ID)
      useQueryStore.setState({
        tabs: {
          'query-1': makeTabState({
            status: 'success',
            view: { slot: { totalRows: 42 } },
            executionTimeMs: 12,
            totalTimeMs: 150,
            activeBottomPanelItem: { type: 'table-data', tabId: 'table-1' },
          }),
        },
      })
      useTableDataStore.setState({
        tabs: {
          'table-1': makeStatusBarTableState({ view: { slot: { viewRowCount: 1 } } }),
        },
      })

      render(<StatusBar />)

      expect(screen.getByTestId('table-data-info')).toBeInTheDocument()
      expect(screen.getByTestId('table-data-rows')).toHaveTextContent('Rows 1')
      expect(screen.queryByTestId('query-info')).not.toBeInTheDocument()

      const onCancel = vi.fn()
      startVisibleTableCopy(onCancel)
      await user.click(screen.getByTestId('row-action-cancel'))
      expect(onCancel).toHaveBeenCalledExactlyOnceWith()
    })

    it('shows the row count and exec time in form view too', () => {
      setupStandaloneTableTab()
      useTableDataStore.setState({
        tabs: {
          'table-1': makeStatusBarTableState({
            view: { mode: 'form' },
            page: { executionTimeMs: 42 },
          }),
        },
      })

      render(<StatusBar />)

      expect(screen.getByTestId('table-data-rows')).toHaveTextContent('Rows 3')
      expect(screen.getByTestId('table-data-time')).toHaveTextContent('Exec 42 ms')
    })

    it('omits the exec time when the table load reported none', () => {
      setupStandaloneTableTab()
      useTableDataStore.setState({
        tabs: { 'table-1': makeStatusBarTableState({ page: { executionTimeMs: 0 } }) },
      })

      render(<StatusBar />)

      expect(screen.getByTestId('table-data-rows')).toHaveTextContent('Rows 3')
      expect(screen.queryByTestId('table-data-time')).not.toBeInTheDocument()
    })

    it('shows the loading, restoring and row-action states as pending work', async () => {
      const user = userEvent.setup()
      setupStandaloneTableTab()
      useTableDataStore.setState({
        tabs: { 'table-1': makeStatusBarTableState({ page: { isLoading: true } }) },
      })
      const { unmount } = render(<StatusBar />)
      expect(screen.getByTestId('status-pending-work-label')).toHaveTextContent('Loading...')
      expect(screen.queryByTestId('row-action-cancel')).not.toBeInTheDocument()
      unmount()

      act(() => {
        useTableDataStore.setState({
          tabs: {
            'table-1': makeStatusBarTableState({
              page: { isLoading: true },
              view: {
                residency: {
                  rows: { status: 'restoring', isActive: true, inactiveSince: null },
                },
              },
            }),
          },
        })
      })
      const restoring = render(<StatusBar />)
      expect(screen.getByTestId('status-pending-work-label')).toHaveTextContent(
        'Restoring cached rows...'
      )
      restoring.unmount()

      act(() => {
        useTableDataStore.setState({ tabs: { 'table-1': makeStatusBarTableState() } })
      })
      const onCancel = vi.fn()
      startVisibleTableCopy(onCancel)
      render(<StatusBar />)
      expect(screen.getByTestId('status-pending-work-label')).toHaveTextContent('Copying… 2 of 5')
      await user.click(screen.getByTestId('row-action-cancel'))
      expect(onCancel).toHaveBeenCalledExactlyOnceWith()
    })
  })

  describe('query result pending work', () => {
    function setupQueryTab(overrides: MakeTabStateOverrides) {
      setupActiveConnection()
      seedActiveWorkspaceTab(queryTab(TEST_TAB_ID, 'Query 1'))
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: makeTabState(
            mergedTabStateOverrides(
              {
                status: 'success',
                view: {
                  slot: {
                    totalRows: 100000,
                    viewRowCount: 100000,
                    queryId: 'q1',
                    columns: ID_INT_COLUMNS,
                  },
                },
              },
              overrides
            )
          ),
        },
      })
    }

    it('shows nothing pending for a settled result', () => {
      setupQueryTab({})
      render(<StatusBar />)
      expect(screen.queryByTestId('status-pending-work')).not.toBeInTheDocument()
      expect(screen.getByTestId('query-rows')).toHaveTextContent('100,000 rows')
    })

    it('shows "Filtering…" next to the still-visible count', () => {
      setupQueryTab({
        view: { spec: { applying: 'filter' } },
      })
      render(<StatusBar />)
      expect(screen.getByTestId('status-pending-work-label')).toHaveTextContent('Filtering…')
      expect(screen.getByTestId('query-rows')).toHaveTextContent('100,000 rows')
    })

    it('shows and announces "Loading rows X–Y…" for a pending window', () => {
      setupQueryTab({
        view: { window: { pendingRange: [PENDING_WINDOW_START, PENDING_WINDOW_END] } },
      })
      render(<StatusBar />)
      expect(screen.getByTestId('status-pending-work-label')).toHaveTextContent(
        'Loading rows 12,001–13,000…'
      )
      expect(screen.getByRole('status')).toHaveTextContent('Loading rows 12,001–13,000…')
    })

    it('shows the row-action progress with a Cancel that cancels the action', async () => {
      const user = userEvent.setup()
      const onCancel = vi.fn()
      setupQueryTab({})
      act(() => {
        useQueryStore.getState().beginRowAction(activeQuerySurfaceRef(TEST_TAB_ID), {
          verb: 'Copying',
          total: 12340,
          onCancel: onCancel,
        })
      })
      render(<StatusBar />)
      expect(screen.queryByTestId('status-pending-work')).not.toBeInTheDocument()

      act(() => {
        const result = useQueryStore.getState().tabs[TEST_TAB_ID].results[0]
        const rowAction = requireDefined(result.view.rowAction, 'result rowAction')
        useQueryStore.setState((state) => ({
          tabs: {
            ...state.tabs,
            [TEST_TAB_ID]: {
              ...state.tabs[TEST_TAB_ID],
              results: [
                resultWith(
                  {
                    view: { rowAction: { ...rowAction, done: 4000, visible: true } },
                  },
                  result
                ),
              ],
            },
          },
        }))
      })
      expect(screen.getByTestId('status-pending-work-label')).toHaveTextContent(
        'Copying… 4,000 of 12,340'
      )
      expect(screen.getByRole('status')).toHaveTextContent('Copying… 12,340 rows')
      await user.click(screen.getByTestId('row-action-cancel'))
      expect(onCancel).toHaveBeenCalledExactlyOnceWith()
    })

    it('shows the delete progress without Cancel', () => {
      setupQueryTab({
        view: {
          rowAction: {
            actionId: 1,
            verb: 'Deleting',
            done: 1200,
            total: 4200,
            cancellable: false,
            visible: true,
          },
        },
      })
      render(<StatusBar />)
      expect(screen.getByTestId('status-pending-work-label')).toHaveTextContent(
        'Deleting… 1,200 of 4,200'
      )
      expect(screen.queryByTestId('row-action-cancel')).not.toBeInTheDocument()
    })
  })

  describe('run export progress', () => {
    const WRITING_PROGRESS = {
      runFilePath: '/tmp/run.md',
      phase: 'writing' as const,
      statementNumber: 2,
      statementCount: 5,
      rowsWritten: 1_234_567,
      bytesWritten: 88_290_918,
    }

    function setupRunInSecondTab() {
      setupActiveConnection()
      useWorkspaceStore.setState({
        tabsByConnection: {
          [TEST_CONNECTION_ID]: [queryTab(TEST_TAB_ID, 'Query 1'), queryTab('tab-2', 'Query 2')],
        },
        activeTabByConnection: { [TEST_CONNECTION_ID]: TEST_TAB_ID },
      })
      seedVisibleConnection(TEST_CONNECTION_ID)
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: makeTabState({ status: 'idle' }),
          'tab-2': makeTabState({
            status: 'running',
            connectionId: TEST_CONNECTION_ID,
            runExport: {
              runId: 'run-1',
              runFilePath: '/tmp/run.md',
              progress: WRITING_PROGRESS,
              isActive: true,
            },
          }),
        },
      })
    }

    it('shows a run from another tab with Cancel and opens that tab from its label', async () => {
      const user = userEvent.setup()
      setupRunInSecondTab()
      render(<StatusBar />)

      const label = screen.getByTestId('status-run-progress-label')
      expect(label).toHaveTextContent(
        'Query 2 · Writing statement 2 of 5 · 1,234,567 rows · 84.2 MB'
      )
      await user.click(screen.getByTestId('status-run-cancel'))
      expect(ipc.payloads('cancel_query')[0]).toMatchObject({ tabId: 'tab-2' })

      await user.click(label)

      expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe('tab-2')
      expect(screen.getByTestId('status-run-progress-label')).toHaveTextContent(
        /^Writing statement 2 of 5/
      )
      expect(screen.queryByTestId('status-run-cancel')).not.toBeInTheDocument()
      expect(screen.queryByTestId('query-running-info')).not.toBeInTheDocument()
    })

    it.each([
      [{ progress: null, isCancelling: false }, 'Starting the run…'],
      [
        { progress: { ...WRITING_PROGRESS, phase: 'queued' as const }, isCancelling: false },
        'Waiting for the editor session',
      ],
      [
        { progress: { ...WRITING_PROGRESS, phase: 'running' as const }, isCancelling: false },
        'Running statement 2 of 5',
      ],
      [{ progress: WRITING_PROGRESS, isCancelling: true }, 'Cancelling…'],
    ])('labels the active tab run %o as %s', ({ progress, isCancelling }, expectedLabel) => {
      setupRunInSecondTab()
      act(() => {
        useWorkspaceStore.setState({ activeTabByConnection: { [TEST_CONNECTION_ID]: 'tab-2' } })
        useQueryStore.setState((state) => ({
          tabs: {
            ...state.tabs,
            'tab-2': {
              ...state.tabs['tab-2'],
              isCancelling: isCancelling,
              runExport: {
                runId: 'run-1',
                runFilePath: '/tmp/run.md',
                progress: progress,
                isActive: true,
              },
            },
          },
        }))
      })

      render(<StatusBar />)

      expect(screen.getByTestId('status-run-progress-label')).toHaveTextContent(expectedLabel)
    })
  })

  describe('schema indexing indicator', () => {
    afterEach(() => {
      if (vi.isFakeTimers()) {
        act(() => {
          vi.runOnlyPendingTimers()
        })
      }
      vi.useRealTimers()
    })

    it('shows indexing indicator with correct table counts when status is building', () => {
      useThemeStore.setState({ resolvedTheme: 'dark' })
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'building',
            phase: 'embedding',
            tablesDone: 3,
            tablesTotal: 10,
            lastBuildTimestamp: 0,
          },
        },
      })

      render(<StatusBar />)

      expect(screen.getByTestId('indexing-indicator')).toBeInTheDocument()
      expect(screen.getByTestId('indexing-text')).toHaveTextContent('Indexing 3/10')
    })

    it('shows "Reading schema..." during loading_schema phase with no tables yet (dark)', () => {
      useThemeStore.setState({ resolvedTheme: 'dark' })
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'building',
            phase: 'loading_schema',
            tablesDone: 0,
            tablesTotal: 0,
            lastBuildTimestamp: 0,
          },
        },
      })

      render(<StatusBar />)

      expect(screen.getByTestId('indexing-text')).toHaveTextContent('Reading schema...')
    })

    it('shows table count during loading_schema phase when tablesDone > 0', () => {
      useThemeStore.setState({ resolvedTheme: 'dark' })
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'building',
            phase: 'loading_schema',
            tablesDone: 12,
            tablesTotal: 0,
            lastBuildTimestamp: 0,
          },
        },
      })

      render(<StatusBar />)

      expect(screen.getByTestId('indexing-text')).toHaveTextContent('Reading schema (12 tables)...')
    })

    it('shows count-based finalizing indicator after embedding table progress reaches completion', () => {
      useThemeStore.setState({ resolvedTheme: 'dark' })
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'building',
            phase: 'finalizing',
            tablesDone: 20,
            tablesTotal: 20,
            lastBuildTimestamp: 0,
          },
        },
      })

      render(<StatusBar />)

      const indicator = screen.getByTestId('indexing-indicator')
      expect(screen.getByTestId('indexing-text')).toHaveTextContent('Finalizing 20/20')
      expect(indicator).toHaveAttribute('role', 'progressbar')
      expect(indicator).toHaveAttribute('aria-valuenow', '20')
      expect(indicator).toHaveAttribute('aria-valuemax', '20')
    })

    it('shows "Preparing index..." when phase is null (build just started)', () => {
      useThemeStore.setState({ resolvedTheme: 'dark' })
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'building',
            phase: null,
            tablesDone: 0,
            tablesTotal: 0,
            lastBuildTimestamp: 0,
          },
        },
      })

      render(<StatusBar />)

      expect(screen.getByTestId('indexing-text')).toHaveTextContent('Reading schema...')
    })

    it('uses role="status" (not "progressbar") during loading_schema phase', () => {
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'building',
            phase: 'loading_schema',
            tablesDone: 4,
            tablesTotal: 0,
            lastBuildTimestamp: 0,
          },
        },
      })

      render(<StatusBar />)

      const indicator = screen.getByTestId('indexing-indicator')
      expect(indicator).toHaveAttribute('role', 'status')
      expect(indicator).not.toHaveAttribute('aria-valuenow')
    })

    it('shows completion flash when status transitions to ready', () => {
      vi.useFakeTimers()
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'building',
            phase: 'embedding',
            tablesDone: 10,
            tablesTotal: 10,
            lastBuildTimestamp: 0,
          },
        },
      })

      const { rerender } = render(<StatusBar />)

      expect(screen.getByTestId('indexing-indicator')).toBeInTheDocument()

      // Transition to ready
      act(() => {
        useSchemaIndexStore.setState({
          connections: {
            [TEST_CONNECTION_ID]: {
              status: 'ready',
              phase: null,
              tablesDone: 10,
              tablesTotal: 10,
              lastBuildTimestamp: Date.now(),
            },
          },
        })
        rerender(<StatusBar />)
      })

      act(() => {
        vi.advanceTimersByTime(ANIMATION_FRAME_MS)
      })

      expect(screen.getByTestId('indexing-ready')).toBeInTheDocument()
      expect(screen.queryByTestId('indexing-indicator')).not.toBeInTheDocument()
    })

    it('completion flash disappears after 2 seconds', () => {
      vi.useFakeTimers()
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'building',
            phase: 'embedding',
            tablesDone: 10,
            tablesTotal: 10,
            lastBuildTimestamp: 0,
          },
        },
      })

      render(<StatusBar />)

      // Transition to ready
      act(() => {
        useSchemaIndexStore.setState({
          connections: {
            [TEST_CONNECTION_ID]: {
              status: 'ready',
              phase: null,
              tablesDone: 10,
              tablesTotal: 10,
              lastBuildTimestamp: Date.now(),
            },
          },
        })
      })

      act(() => {
        vi.advanceTimersByTime(ANIMATION_FRAME_MS)
      })

      expect(screen.getByTestId('indexing-ready')).toBeInTheDocument()

      // Advance past the 2s flash duration + 500ms fade
      act(() => {
        vi.advanceTimersByTime(READY_FLASH_EXPIRE_MS)
      })

      expect(screen.queryByTestId('indexing-ready')).not.toBeInTheDocument()
    })

    it('shows error flash when status transitions to error', () => {
      vi.useFakeTimers()
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'building',
            phase: 'embedding',
            tablesDone: 5,
            tablesTotal: 10,
            lastBuildTimestamp: 0,
          },
        },
      })

      const { rerender } = render(<StatusBar />)

      // Transition to error
      act(() => {
        useSchemaIndexStore.setState({
          connections: {
            [TEST_CONNECTION_ID]: {
              status: 'error',
              phase: null,
              tablesDone: 5,
              tablesTotal: 10,
              lastBuildTimestamp: 0,
              error: 'Connection lost',
            },
          },
        })
        rerender(<StatusBar />)
      })

      act(() => {
        vi.advanceTimersByTime(ANIMATION_FRAME_MS)
      })

      expect(screen.getByTestId('indexing-error')).toBeInTheDocument()
      expect(screen.queryByTestId('indexing-indicator')).not.toBeInTheDocument()
    })

    it('error flash disappears after 3 seconds', () => {
      vi.useFakeTimers()
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'building',
            phase: 'embedding',
            tablesDone: 5,
            tablesTotal: 10,
            lastBuildTimestamp: 0,
          },
        },
      })

      render(<StatusBar />)

      // Transition to error
      act(() => {
        useSchemaIndexStore.setState({
          connections: {
            [TEST_CONNECTION_ID]: {
              status: 'error',
              phase: null,
              tablesDone: 5,
              tablesTotal: 10,
              lastBuildTimestamp: 0,
              error: 'Failed',
            },
          },
        })
      })

      act(() => {
        vi.advanceTimersByTime(ANIMATION_FRAME_MS)
      })

      expect(screen.getByTestId('indexing-error')).toBeInTheDocument()

      // Advance past the 3s flash duration + 500ms fade
      act(() => {
        vi.advanceTimersByTime(ERROR_FLASH_EXPIRE_MS)
      })

      expect(screen.queryByTestId('indexing-error')).not.toBeInTheDocument()
    })

    it('does not show any indicator when status is not_configured or no index state exists', () => {
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'not_configured',
            phase: null,
            tablesDone: 0,
            tablesTotal: 0,
            lastBuildTimestamp: 0,
          },
        },
      })

      render(<StatusBar />)
      expect(screen.queryByTestId('indexing-indicator')).not.toBeInTheDocument()
      expect(screen.queryByTestId('indexing-ready')).not.toBeInTheDocument()
      expect(screen.queryByTestId('indexing-error')).not.toBeInTheDocument()

      act(() => {
        useSchemaIndexStore.setState({ connections: {} })
      })
      expect(screen.queryByTestId('indexing-indicator')).not.toBeInTheDocument()
      expect(screen.queryByTestId('indexing-ready')).not.toBeInTheDocument()
      expect(screen.queryByTestId('indexing-error')).not.toBeInTheDocument()
    })

    it('has correct ARIA attributes when building', () => {
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'building',
            phase: 'embedding',
            tablesDone: 7,
            tablesTotal: 15,
            lastBuildTimestamp: 0,
          },
        },
      })

      render(<StatusBar />)

      const indicator = screen.getByTestId('indexing-indicator')
      expect(indicator).toHaveAttribute('role', 'progressbar')
      expect(indicator).toHaveAttribute('aria-valuenow', '7')
      expect(indicator).toHaveAttribute('aria-valuemin', '0')
      expect(indicator).toHaveAttribute('aria-valuemax', '15')
      expect(indicator).toHaveAttribute('aria-valuetext', 'Schema indexing progress: 7 of 15')
    })

    it('has aria-live="polite" region', () => {
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'building',
            phase: 'embedding',
            tablesDone: 1,
            tablesTotal: 5,
            lastBuildTimestamp: 0,
          },
        },
      })

      render(<StatusBar />)

      const liveRegion = screen.getByTestId('indexing-indicator').parentElement
      expect(liveRegion).toHaveAttribute('aria-live', 'polite')
    })
  })
})
