import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useProcessListStore } from '../../../../stores/processlist-store'
import { useConnectionStore } from '../../../../stores/connection-store'
import { makeActiveConnection, makeSavedConnection } from '../../../helpers/connection-test-utils'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  PRIMARY_PROCESS_ID,
  SECONDARY_PROCESS_ID,
  renderProcessListToolbar,
  resetProcessListToolbarState,
} from './test-helpers'

beforeEach(() => {
  resetProcessListToolbarState()
})

describe('ProcessListToolbar controls', () => {
  it('renders refresh button and kill button', () => {
    renderProcessListToolbar()
    expect(screen.getByTestId('processlist-refresh-button')).toBeInTheDocument()
    expect(screen.getByTestId('processlist-kill-button')).toBeInTheDocument()
  })

  it('shows process count via StatusArea', () => {
    renderProcessListToolbar()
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

    renderProcessListToolbar()

    expect(screen.getByTestId('processlist-readonly-badge')).toBeInTheDocument()
    expect(screen.getByText(/READ-ONLY/)).toBeInTheDocument()
  })

  it('calls onRefresh when refresh button is clicked', async () => {
    const onRefresh = vi.fn()
    const user = userEvent.setup()
    renderProcessListToolbar(onRefresh)
    await user.click(screen.getByTestId('processlist-refresh-button'))
    expect(onRefresh).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'click' }))
  })

  it('disables kill button when no rows are selected', () => {
    renderProcessListToolbar()
    expect(screen.getByTestId('processlist-kill-button')).toBeDisabled()
  })

  it('enables kill button when rows are selected', () => {
    act(() => {
      useProcessListStore.setState({
        selectedIdsByConnection: { [TEST_CONNECTION_ID]: new Set([PRIMARY_PROCESS_ID]) },
      })
    })
    renderProcessListToolbar()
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
    renderProcessListToolbar()
    expect(screen.getByTestId('processlist-kill-button')).not.toBeDisabled()
  })

  it('shows Kill N when N processes are selected', () => {
    act(() => {
      useProcessListStore.setState({
        selectedIdsByConnection: { [TEST_CONNECTION_ID]: new Set([PRIMARY_PROCESS_ID]) },
      })
    })
    renderProcessListToolbar()
    expect(screen.getByTestId('processlist-kill-button')).toHaveTextContent('Kill 1 Query')
  })

  it('renders interval dropdown', () => {
    renderProcessListToolbar()
    expect(screen.getByTestId('processlist-interval-dropdown')).toBeInTheDocument()
  })

  it('defaults the filter dropdown to exclude idle', () => {
    renderProcessListToolbar()

    expect(screen.getByTestId('processlist-filter-dropdown')).toHaveTextContent('Exclude idle')
  })

  it('sizes the toolbar dropdown triggers to their content', () => {
    renderProcessListToolbar()

    for (const testId of ['processlist-filter-dropdown', 'processlist-interval-dropdown']) {
      const trigger = screen.getByTestId(testId)
      expect(trigger).toHaveAttribute('data-width', 'auto')
      expect(trigger).toHaveAttribute('data-size', 'sm')
    }
  })

  it('updates the filter dropdown state when show all is selected', async () => {
    const user = userEvent.setup()

    renderProcessListToolbar()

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
              id: PRIMARY_PROCESS_ID,
              user: 'root',
              host: 'localhost',
              db: 'test',
              command: 'Query',
              time: 5,
              state: 'running',
              info: 'SELECT 1',
            },
            {
              id: SECONDARY_PROCESS_ID,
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

    renderProcessListToolbar()

    expect(screen.getByText('1 row')).toBeInTheDocument()
  })
})
