import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useProcessListStore } from '../../../../stores/processlist-store'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import { ipc, expectToast } from '../../../ipc-mock'
import {
  PRIMARY_PROCESS_ID,
  SECONDARY_PROCESS_ID,
  renderProcessListToolbar,
  resetProcessListToolbarState,
} from './test-helpers'

beforeEach(() => {
  resetProcessListToolbarState()
})

describe('ProcessListToolbar kill flow', () => {
  it('opens confirm dialog and shows truncated SQL on kill click', async () => {
    act(() => {
      useProcessListStore.setState({
        selectedIdsByConnection: { [TEST_CONNECTION_ID]: new Set([PRIMARY_PROCESS_ID]) },
        isConfirmDialogOpenByConnection: { [TEST_CONNECTION_ID]: true },
      })
    })
    renderProcessListToolbar()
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

    const originalKill = useProcessListStore.getState().killSelectedProcesses
    act(() => {
      useProcessListStore.setState({
        killSelectedProcesses: vi.fn().mockRejectedValue(new Error('Connection lost')),
      })
    })

    renderProcessListToolbar()

    const confirmBtn = screen.getByRole('button', { name: 'Kill' })
    await userEvent.click(confirmBtn)

    await vi.waitFor(() => {
      expect(
        useProcessListStore.getState().isConfirmDialogOpenByConnection[TEST_CONNECTION_ID]
      ).toBeFalsy()
    })

    await vi.waitFor(async () => {
      await expectToast('error', 'Kill failed')
    })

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

    ipc.override('kill_queries', () => [{ id: PRIMARY_PROCESS_ID, success: true, error: null }])

    renderProcessListToolbar()

    const confirmBtn = screen.getByRole('button', { name: 'Kill' })
    await userEvent.click(confirmBtn)

    await vi.waitFor(() => {
      expect(screen.getByTestId('kill-summary-dialog')).toBeInTheDocument()
    })

    await vi.waitFor(async () => {
      await expectToast('success', '1 process killed')
    })

    await userEvent.click(screen.getByTestId('kill-summary-done-button'))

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

    ipc.override('kill_queries', () => [
      { id: PRIMARY_PROCESS_ID, success: false, error: 'Access denied' },
    ])

    renderProcessListToolbar()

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
      { id: PRIMARY_PROCESS_ID, success: true, error: null },
      { id: SECONDARY_PROCESS_ID, success: false, error: 'Permission denied' },
    ])

    renderProcessListToolbar()

    await userEvent.click(screen.getByRole('button', { name: 'Kill' }))

    await vi.waitFor(async () => {
      await expectToast('success', '1 process killed')
      await expectToast('warning', '1 process failed to kill')
    })
  })
})
