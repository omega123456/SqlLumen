import { resultWith } from '../../../helpers/query-store-fixtures'
import { requireDefined } from '../../../helpers/assertion-utils'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import { StatusBar } from '../../../../components/layout/StatusBar'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import {
  seedActiveWorkspaceTab,
  seedVisibleConnection,
} from '../../../helpers/workspace-test-utils'
import { useQueryStore, activeQuerySurfaceRef } from '../../../../stores/query-store'
import { useTableDataStore } from '../../../../stores/table-data-store'
import userEvent from '@testing-library/user-event'
import {
  ID_INT_COLUMNS,
  makeTabState,
  mergedTabStateOverrides,
  type MakeTabStateOverrides,
} from '../../../helpers/query-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import { queryTab, tableTab } from '../../../helpers/workspace-tab-fixtures'
import {
  PENDING_WINDOW_START,
  PENDING_WINDOW_END,
  setupActiveConnection,
  setupStandaloneTableTab,
  startVisibleTableCopy,
  makeStatusBarTableState,
  setUpStatusBarTest,
  cleanUpStatusBarTest,
} from './test-helpers'
import {
  QUERY_INFO_FIXTURES,
  QUERY_PENDING_WORK_FIXTURES,
  TABLE_FORM_EXECUTION_TIME_MS,
} from './StatusBar.fixtures'

beforeEach(() => {
  setUpStatusBarTest()
})
afterEach(async () => {
  await cleanUpStatusBarTest()
})

describe('StatusBar', () => {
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
            view: { slot: { totalRows: QUERY_INFO_FIXTURES.success.totalRows } },
            executionTimeMs: QUERY_INFO_FIXTURES.success.executionTimeMs,
            totalTimeMs: QUERY_INFO_FIXTURES.success.totalTimeMs,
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
            page: { executionTimeMs: TABLE_FORM_EXECUTION_TIME_MS },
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
                    totalRows: QUERY_PENDING_WORK_FIXTURES.settledRowCount,
                    viewRowCount: QUERY_PENDING_WORK_FIXTURES.settledRowCount,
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
          total: QUERY_PENDING_WORK_FIXTURES.copyTotal,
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
                    view: {
                      rowAction: {
                        ...rowAction,
                        done: QUERY_PENDING_WORK_FIXTURES.copyDone,
                        visible: true,
                      },
                    },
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
          rowAction: QUERY_PENDING_WORK_FIXTURES.deleteRowAction,
        },
      })
      render(<StatusBar />)
      expect(screen.getByTestId('status-pending-work-label')).toHaveTextContent(
        'Deleting… 1,200 of 4,200'
      )
      expect(screen.queryByTestId('row-action-cancel')).not.toBeInTheDocument()
    })
  })
})
