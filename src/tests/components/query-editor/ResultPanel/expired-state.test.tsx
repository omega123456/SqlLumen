import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { ResultPanel } from '../../../../components/query-editor/ResultPanel'
import { useQueryStore } from '../../../../stores/query-store'
import { createDeferred } from '../../../helpers/assertion-utils'
import { resultWith } from '../../../helpers/query-store-fixtures'
import { ID_INT_COLUMNS, makeTabState, withRows } from '../../../helpers/query-test-utils'
import { ipc } from '../../../ipc-mock'

const TAB_ID = 'test-tab-expired'
const CONN_ID = 'conn-expired-1'
const REFRESHED_EXECUTION_TIME_MS = 5
const INACTIVE_SINCE_TIMESTAMP_MS = 123

interface ExecuteQueryResponse {
  queryId: string
  columns: { name: string; dataType: string }[]
  totalRows: number
  executionTimeMs: number
  affectedRows: number
  rows: unknown[][]
  autoLimitApplied: boolean
}

function setTabWithExpiredResult() {
  act(() => {
    useQueryStore.setState({
      tabs: {
        [TAB_ID]: makeTabState({
          content: 'SELECT * FROM users',
          tabStatus: 'success',
          connectionId: CONN_ID,
          results: [
            resultWith({
              resultStatus: 'success',
              lastExecutedSql: 'SELECT * FROM users',
              ...withRows([[1]]),
              view: {
                slot: {
                  queryId: 'q-expired-1',
                  columns: ID_INT_COLUMNS,
                  totalRows: 1,
                },
                residency: { isExpired: true },
              },
            }),
          ],
        }),
      },
    })
  })
}

function setTabWithRestoringRows() {
  act(() => {
    useQueryStore.setState({
      tabs: {
        [TAB_ID]: makeTabState({
          content: 'SELECT * FROM users',
          tabStatus: 'success',
          connectionId: CONN_ID,
          results: [
            resultWith({
              resultStatus: 'success',
              lastExecutedSql: 'SELECT * FROM users',
              ...withRows([]),
              view: {
                slot: {
                  queryId: 'q-restoring-1',
                  columns: ID_INT_COLUMNS,
                  totalRows: 1,
                },
                residency: {
                  rows: {
                    status: 'restoring',
                    isActive: true,
                    inactiveSince: null,
                  },
                },
              },
            }),
          ],
        }),
      },
    })
  })
}

describe('ResultPanel — expired state', () => {
  beforeEach(() => {
    useQueryStore.setState({ tabs: {} })
  })

  it('renders the expired banner when isExpired is true', () => {
    setTabWithExpiredResult()
    render(<ResultPanel tabId={TAB_ID} connectionId={CONN_ID} />)

    expect(screen.getByText('Results expired')).toBeInTheDocument()
    expect(screen.getByText('Cached results are no longer available.')).toBeInTheDocument()
    expect(screen.getByText('Re-run query')).toBeInTheDocument()
  })

  it('has a role="status" wrapper that is always present', () => {
    act(() => {
      useQueryStore.setState({
        tabs: {
          [TAB_ID]: makeTabState({
            tabStatus: 'idle',
            connectionId: CONN_ID,
            results: [],
          }),
        },
      })
    })
    render(<ResultPanel tabId={TAB_ID} connectionId={CONN_ID} />)

    expect(screen.getByTestId('expired-status')).toBeInTheDocument()
    expect(screen.getByTestId('expired-status')).toHaveAttribute('role', 'status')
  })

  it('clicking Re-run query triggers retryExpiredResult', async () => {
    const user = userEvent.setup()
    setTabWithExpiredResult()
    const deferredExecute = createDeferred<ExecuteQueryResponse>()
    ipc.override('execute_query', () => deferredExecute.promise)

    render(<ResultPanel tabId={TAB_ID} connectionId={CONN_ID} />)

    await user.click(screen.getByText('Re-run query'))

    await waitFor(() => {
      expect(screen.getByText('Executing query...')).toBeInTheDocument()
    })
    expect(screen.queryByText('Results expired')).not.toBeInTheDocument()
    expect(screen.queryByTestId('retry-expired-button')).not.toBeInTheDocument()

    deferredExecute.resolve({
      queryId: 'q-refreshed',
      columns: ID_INT_COLUMNS,
      totalRows: 1,
      executionTimeMs: REFRESHED_EXECUTION_TIME_MS,
      affectedRows: 0,
      rows: [[1]],
      autoLimitApplied: false,
    })

    await waitFor(() => {
      const tab = useQueryStore.getState().tabs[TAB_ID]
      const result = tab?.results[0]
      expect(result?.view.residency.isExpired).toBe(false)
    })
  })

  it('does not show expired banner when isExpired is false', () => {
    act(() => {
      useQueryStore.setState({
        tabs: {
          [TAB_ID]: makeTabState({
            content: 'SELECT 1',
            tabStatus: 'success',
            connectionId: CONN_ID,
            results: [
              resultWith({
                resultStatus: 'success',
                lastExecutedSql: 'SELECT 1',
                ...withRows([[1]]),
                view: {
                  slot: {
                    queryId: 'q-ok',
                    columns: ID_INT_COLUMNS,
                    totalRows: 1,
                  },
                  residency: { isExpired: false },
                },
              }),
            ],
          }),
        },
      })
    })
    render(<ResultPanel tabId={TAB_ID} connectionId={CONN_ID} />)

    expect(screen.queryByText('Results expired')).not.toBeInTheDocument()
  })

  it('renders the restoring overlay for frontend row restore without showing expired UI', () => {
    setTabWithRestoringRows()
    render(<ResultPanel tabId={TAB_ID} connectionId={CONN_ID} />)

    expect(screen.getByTestId('result-panel')).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByTestId('query-result-restore-overlay')).toHaveAttribute('role', 'status')
    expect(screen.getByTestId('query-result-restore-overlay')).toHaveAttribute(
      'aria-live',
      'polite'
    )
    expect(screen.getByText('Restoring cached results…')).toBeInTheDocument()
    expect(screen.queryByText('Results expired')).not.toBeInTheDocument()
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'true')
  })

  it('does not block a resident active result when another result in the tab is restoring', () => {
    act(() => {
      useQueryStore.setState({
        tabs: {
          [TAB_ID]: makeTabState({
            content: 'SELECT 1; SELECT 2',
            tabStatus: 'restoring',
            prevTabStatus: 'success',
            connectionId: CONN_ID,
            results: [
              resultWith({
                resultStatus: 'success',
                ...withRows([[1]]),
                view: {
                  slot: {
                    queryId: 'q-active-1',
                    columns: ID_INT_COLUMNS,
                    totalRows: 1,
                  },
                  residency: {
                    rows: {
                      status: 'resident',
                      isActive: true,
                      inactiveSince: null,
                    },
                  },
                },
              }),
              resultWith({
                resultStatus: 'success',
                ...withRows([]),
                view: {
                  slot: {
                    queryId: 'q-restoring-2',
                    columns: ID_INT_COLUMNS,
                    totalRows: 1,
                  },
                  residency: {
                    rows: {
                      status: 'restoring',
                      isActive: false,
                      inactiveSince: INACTIVE_SINCE_TIMESTAMP_MS,
                    },
                  },
                },
              }),
            ],
          }),
        },
      })
    })

    render(<ResultPanel tabId={TAB_ID} connectionId={CONN_ID} />)

    expect(screen.queryByTestId('query-result-restore-overlay')).not.toBeInTheDocument()
    expect(screen.getByTestId('result-panel')).toHaveAttribute('aria-busy', 'false')
  })
})
