import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ProcessListToolbar } from '../../../components/processlist/ProcessListToolbar'
import { useProcessListStore } from '../../../stores/processlist-store'
import { useConnectionStore } from '../../../stores/connection-store'
import { makeActiveConnection, makeSavedConnection } from '../../helpers/connection-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { ipc, expectToast } from '../../ipc-mock'

const PRIMARY_PROCESS_ID = 10
const SECONDARY_PROCESS_ID = 11

beforeEach(() => {
  ipc.override('kill_queries', () => [])

  const connection = makeActiveConnection({
    id: TEST_CONNECTION_ID,
    profile: makeSavedConnection({ id: 'profile-1' }),
  })
  act(() => {
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: connection },
      activeTabId: TEST_CONNECTION_ID,
    })
  })

  act(() => {
    useProcessListStore.setState({
      rowsByConnection: {
        [TEST_CONNECTION_ID]: [
          {
            id: 10,
            user: 'root',
            host: 'localhost',
            db: 'test',
            command: 'Query',
            time: 5,
            state: 'running',
            info: 'SELECT 1',
          },
        ],
      },
      lastRefreshedAtByConnection: { [TEST_CONNECTION_ID]: Date.now() },
      selectedIdsByConnection: {},
      refreshIntervalMsByConnection: { [TEST_CONNECTION_ID]: 5000 },
      excludeIdleConnectionsByConnection: {},
      isConfirmDialogOpenByConnection: {},
      isSummaryDialogOpenByConnection: {},
      sortColumnByConnection: {},
      lastErrorToastAtByConnection: {},
      fetchErrorByConnection: {},
      isFetchingByConnection: {},
      fetchGenerationByConnection: {},
      hasFetchedByConnection: {},
    })
  })
})

describe('ProcessListToolbar', () => {
  it('renders refresh button and kill button', () => {
    render(
      <ProcessListToolbar
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        onRefresh={vi.fn()}
      />
    )
    expect(screen.getByTestId('processlist-refresh-button')).toBeInTheDocument()
    expect(screen.getByTestId('processlist-kill-button')).toBeInTheDocument()
  })

  it('shows process count via StatusArea', () => {
    render(
      <ProcessListToolbar
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        onRefresh={vi.fn()}
      />
    )
    expect(screen.getByTestId('status-area')).toBeInTheDocument()
    expect(screen.getByText('1 row')).toBeInTheDocument()
  })

  it('shows read-only badge when connection is read-only', () => {
    const conn = makeActiveConnection({
      id: TEST_CONNECTION_ID,
      profile: makeSavedConnection({ readOnly: true }),
    })
    act(() => {
      useConnectionStore.setState({ activeConnections: { [TEST_CONNECTION_ID]: conn } })
    })

    render(
      <ProcessListToolbar
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        onRefresh={vi.fn()}
      />
    )

    expect(screen.getByTestId('processlist-readonly-badge')).toBeInTheDocument()
    expect(screen.getByText(/READ-ONLY/)).toBeInTheDocument()
  })

  it('calls onRefresh when refresh button is clicked', async () => {
    const onRefresh = vi.fn()
    const user = userEvent.setup()
    render(
      <ProcessListToolbar
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        onRefresh={onRefresh}
      />
    )
    await user.click(screen.getByTestId('processlist-refresh-button'))
    expect(onRefresh).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'click' }))
  })

  it('disables kill button when no rows are selected', () => {
    render(
      <ProcessListToolbar
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        onRefresh={vi.fn()}
      />
    )
    expect(screen.getByTestId('processlist-kill-button')).toBeDisabled()
  })

  it('enables kill button when rows are selected', () => {
    act(() => {
      useProcessListStore.setState({
        selectedIdsByConnection: { [TEST_CONNECTION_ID]: new Set([PRIMARY_PROCESS_ID]) },
      })
    })
    render(
      <ProcessListToolbar
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        onRefresh={vi.fn()}
      />
    )
    expect(screen.getByTestId('processlist-kill-button')).not.toBeDisabled()
  })

  it('enables kill button when a row is selected on a read-only connection', () => {
    const conn = makeActiveConnection({
      id: TEST_CONNECTION_ID,
      profile: makeSavedConnection({ readOnly: true }),
    })
    act(() => {
      useConnectionStore.setState({ activeConnections: { [TEST_CONNECTION_ID]: conn } })
      useProcessListStore.setState({
        selectedIdsByConnection: { [TEST_CONNECTION_ID]: new Set([PRIMARY_PROCESS_ID]) },
      })
    })
    render(
      <ProcessListToolbar
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        onRefresh={vi.fn()}
      />
    )
    expect(screen.getByTestId('processlist-kill-button')).not.toBeDisabled()
  })

  it('shows Kill N when N processes are selected', () => {
    act(() => {
      useProcessListStore.setState({
        selectedIdsByConnection: { [TEST_CONNECTION_ID]: new Set([PRIMARY_PROCESS_ID]) },
      })
    })
    render(
      <ProcessListToolbar
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        onRefresh={vi.fn()}
      />
    )
    expect(screen.getByTestId('processlist-kill-button')).toHaveTextContent('Kill 1 Query')
  })

  it('renders interval dropdown', () => {
    render(
      <ProcessListToolbar
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        onRefresh={vi.fn()}
      />
    )
    expect(screen.getByTestId('processlist-interval-dropdown')).toBeInTheDocument()
  })

  it('defaults the filter dropdown to exclude idle', () => {
    render(
      <ProcessListToolbar
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        onRefresh={vi.fn()}
      />
    )

    expect(screen.getByTestId('processlist-filter-dropdown')).toHaveTextContent('Exclude idle')
  })

  it('sizes the toolbar dropdown triggers to their content', () => {
    render(
      <ProcessListToolbar
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        onRefresh={vi.fn()}
      />
    )

    for (const testId of ['processlist-filter-dropdown', 'processlist-interval-dropdown']) {
      const trigger = screen.getByTestId(testId)
      expect(trigger).toHaveAttribute('data-width', 'auto')
      expect(trigger).toHaveAttribute('data-size', 'sm')
    }
  })

  it('updates the filter dropdown state when show all is selected', async () => {
    const user = userEvent.setup()

    render(
      <ProcessListToolbar
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        onRefresh={vi.fn()}
      />
    )

    await user.click(screen.getByTestId('processlist-filter-dropdown'))
    await user.click(screen.getByTestId('processlist-filter-dropdown-option-show-all'))

    expect(
      useProcessListStore.getState().excludeIdleConnectionsByConnection[TEST_CONNECTION_ID]
    ).toBe(false)
    expect(screen.getByTestId('processlist-filter-dropdown')).toHaveTextContent('Show all')
  })

  it('shows the filtered process count when idle rows are excluded', () => {
    act(() => {
      useProcessListStore.setState({
        rowsByConnection: {
          [TEST_CONNECTION_ID]: [
            {
              id: 10,
              user: 'root',
              host: 'localhost',
              db: 'test',
              command: 'Query',
              time: 5,
              state: 'running',
              info: 'SELECT 1',
            },
            {
              id: 11,
              user: 'app',
              host: 'localhost',
              db: 'test',
              command: 'Sleep',
              time: 25,
              state: 'idle',
              info: 'SELECT SLEEP(25)',
            },
          ],
        },
      })
    })

    render(
      <ProcessListToolbar
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        onRefresh={vi.fn()}
      />
    )

    expect(screen.getByText('1 row')).toBeInTheDocument()
  })

  it('opens confirm dialog and shows truncated SQL on kill click', async () => {
    act(() => {
      useProcessListStore.setState({
        selectedIdsByConnection: { [TEST_CONNECTION_ID]: new Set([PRIMARY_PROCESS_ID]) },
        isConfirmDialogOpenByConnection: { [TEST_CONNECTION_ID]: true },
      })
    })
    render(
      <ProcessListToolbar
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        onRefresh={vi.fn()}
      />
    )
    // The confirm dialog should be open and show the process ID with truncated SQL
    expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
    expect(screen.getByText(/ID 10/)).toBeInTheDocument()
    expect(screen.getByText(/SELECT 1/)).toBeInTheDocument()
  })

  it('handles kill error with toast and logging', async () => {
    act(() => {
      useProcessListStore.setState({
        selectedIdsByConnection: { [TEST_CONNECTION_ID]: new Set([PRIMARY_PROCESS_ID]) },
        isConfirmDialogOpenByConnection: { [TEST_CONNECTION_ID]: true },
      })
    })

    // Override killSelectedProcesses to throw
    const originalKill = useProcessListStore.getState().killSelectedProcesses
    act(() => {
      useProcessListStore.setState({
        killSelectedProcesses: vi.fn().mockRejectedValue(new Error('Connection lost')),
      })
    })

    render(
      <ProcessListToolbar
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        onRefresh={vi.fn()}
      />
    )

    // Click the Kill button in the confirm dialog
    const confirmBtn = screen.getByRole('button', { name: 'Kill' })
    await userEvent.click(confirmBtn)

    // Should close the confirm dialog after error
    await vi.waitFor(() => {
      expect(
        useProcessListStore.getState().isConfirmDialogOpenByConnection[TEST_CONNECTION_ID]
      ).toBeFalsy()
    })

    await vi.waitFor(async () => {
      await expectToast('error', 'Kill failed')
    })

    // Restore
    act(() => {
      useProcessListStore.setState({ killSelectedProcesses: originalKill })
    })
  })

  it('shows success toast and summary dialog after successful kill and clears selection on dismiss', async () => {
    act(() => {
      useProcessListStore.setState({
        selectedIdsByConnection: { [TEST_CONNECTION_ID]: new Set([PRIMARY_PROCESS_ID]) },
        isConfirmDialogOpenByConnection: { [TEST_CONNECTION_ID]: true },
      })
    })

    ipc.override('kill_queries', () => [{ id: 10, success: true, error: null }])

    render(
      <ProcessListToolbar
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        onRefresh={vi.fn()}
      />
    )

    // Click the Kill button in the confirm dialog
    const confirmBtn = screen.getByRole('button', { name: 'Kill' })
    await userEvent.click(confirmBtn)

    // Summary dialog should appear
    await vi.waitFor(() => {
      expect(screen.getByTestId('kill-summary-dialog')).toBeInTheDocument()
    })

    await vi.waitFor(async () => {
      await expectToast('success', '1 process killed')
    })

    // Click Done to dismiss summary
    await userEvent.click(screen.getByTestId('kill-summary-done-button'))

    // Selection should be cleared
    await vi.waitFor(() => {
      const selected = useProcessListStore.getState().selectedIdsByConnection[TEST_CONNECTION_ID]
      expect(selected?.size ?? 0).toBe(0)
    })
  })

  it('shows warning toast when kill returns failures', async () => {
    act(() => {
      useProcessListStore.setState({
        selectedIdsByConnection: { [TEST_CONNECTION_ID]: new Set([PRIMARY_PROCESS_ID]) },
        isConfirmDialogOpenByConnection: { [TEST_CONNECTION_ID]: true },
      })
    })

    ipc.override('kill_queries', () => [{ id: 10, success: false, error: 'Access denied' }])

    render(
      <ProcessListToolbar
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        onRefresh={vi.fn()}
      />
    )

    await userEvent.click(screen.getByRole('button', { name: 'Kill' }))

    await vi.waitFor(async () => {
      await expectToast('warning', '1 process failed to kill')
    })
  })

  it('shows both success and warning toasts for mixed kill results', async () => {
    act(() => {
      useProcessListStore.setState({
        rowsByConnection: {
          [TEST_CONNECTION_ID]: [
            {
              id: 10,
              user: 'root',
              host: 'localhost',
              db: 'test',
              command: 'Query',
              time: 5,
              state: 'running',
              info: 'SELECT 1',
            },
            {
              id: 11,
              user: 'app',
              host: 'localhost',
              db: 'test',
              command: 'Query',
              time: 1,
              state: 'running',
              info: 'SELECT 2',
            },
          ],
        },
        selectedIdsByConnection: {
          [TEST_CONNECTION_ID]: new Set([PRIMARY_PROCESS_ID, SECONDARY_PROCESS_ID]),
        },
        isConfirmDialogOpenByConnection: { [TEST_CONNECTION_ID]: true },
      })
    })

    ipc.override('kill_queries', () => [
      { id: 10, success: true, error: null },
      { id: 11, success: false, error: 'Permission denied' },
    ])

    render(
      <ProcessListToolbar
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        onRefresh={vi.fn()}
      />
    )

    await userEvent.click(screen.getByRole('button', { name: 'Kill' }))

    await vi.waitFor(async () => {
      await expectToast('success', '1 process killed')
      await expectToast('warning', '1 process failed to kill')
    })
  })
})
