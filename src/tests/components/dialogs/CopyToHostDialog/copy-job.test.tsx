import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CopyToHostDialog from '../../../../components/dialogs/CopyToHostDialog'
import { expectToast, ipc } from '../../../ipc-mock'
import {
  MOCK_PROGRESS_COMPLETED,
  MOCK_PROGRESS_RUNNING,
  defaultProps,
  setUpCopyToHostDialogTest,
  waitForLoaded,
  selectFromDropdown,
  chooseTarget,
} from './test-helpers'

beforeEach(() => {
  setUpCopyToHostDialogTest()
})

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('CopyToHostDialog', () => {
  it('disables Copy until a target DB is set and at least one object is selected', async () => {
    const user = userEvent.setup()
    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()

    const copyBtn = screen.getByTestId('copy-submit-button')
    expect(copyBtn).toBeDisabled()

    // Pick target connection + database
    await chooseTarget(user, 'target-profile', 'target_existing')
    // Still disabled — no object selected
    expect(copyBtn).toBeDisabled()

    // Select an object
    await user.click(screen.getByTestId('copy-object-tables-users'))
    expect(copyBtn).toBeEnabled()
  })

  it('starts a copy and renders polled dual progress reaching a terminal state', async () => {
    const user = userEvent.setup()
    ipc.override('get_copy_progress', () => MOCK_PROGRESS_RUNNING)

    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()

    await chooseTarget(user, 'target-profile', 'target_existing')
    await user.click(screen.getByTestId('copy-object-tables-users'))
    await user.click(screen.getByTestId('copy-submit-button'))

    // Dual progress renders: macro objects count + micro row count
    const progress = await screen.findByTestId('copy-progress')
    await waitFor(() => expect(within(progress).getByText('1 / 3')).toBeInTheDocument())
    expect(screen.getByTestId('copy-row-count')).toBeInTheDocument()

    // The single action button is Cancel while running
    expect(screen.getByTestId('copy-progress-action')).toHaveTextContent('Cancel')

    // Flip to completed -> terminal state with success status + Close relabel
    ipc.override('get_copy_progress', () => MOCK_PROGRESS_COMPLETED)
    await waitFor(() => expect(screen.getByTestId('copy-status-success')).toBeInTheDocument())
    expect(screen.getByTestId('copy-progress-action')).toHaveTextContent('Close')
  })

  it('submits selected non-table objects during Data only copies', async () => {
    const user = userEvent.setup()
    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()

    await chooseTarget(user, 'target-profile', 'target_existing')
    await user.click(screen.getByTestId('copy-object-procedures-sp_recalc'))
    await selectFromDropdown(user, 'copy-type', 'dataOnly')
    await user.click(screen.getByTestId('copy-submit-button'))

    expect(ipc.calls('start_copy_to_host')[0]).toMatchObject({
      params: {
        objects: { tables: [], procedures: ['sp_recalc'] },
        options: { copyStructure: false, copyData: true },
      },
    })
  })

  it('relabels Cancel to Close and renders the cancel status at terminal state', async () => {
    const user = userEvent.setup()
    ipc.override('get_copy_progress', () => MOCK_PROGRESS_RUNNING)

    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()

    await chooseTarget(user, 'target-profile', 'target_existing')
    await user.click(screen.getByTestId('copy-object-tables-users'))
    await user.click(screen.getByTestId('copy-submit-button'))

    await screen.findByTestId('copy-progress')
    expect(screen.getByTestId('copy-progress-action')).toHaveTextContent('Cancel')

    // Cancel -> backend reports cancelled
    ipc.override('get_copy_progress', () => ({
      ...MOCK_PROGRESS_RUNNING,
      status: 'cancelled' as const,
      objectsDone: 1,
    }))
    await user.click(screen.getByTestId('copy-progress-action'))

    await waitFor(() => expect(screen.getByTestId('copy-status-cancel')).toBeInTheDocument())
    expect(screen.getByTestId('copy-progress-action')).toHaveTextContent('Close')
  })

  it('renders the footer hint about foreign-key checks', async () => {
    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()
    expect(screen.getByText(/Foreign-key checks are disabled on the target/)).toBeInTheDocument()
  })

  it('passes every toggled option through to the copy request', async () => {
    const user = userEvent.setup()
    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()

    await chooseTarget(user, 'target-profile', 'target_existing')
    await user.click(screen.getByTestId('copy-object-tables-users'))

    // Flip every option away from its default.
    await user.click(screen.getByTestId('copy-drop-if-exists'))
    await user.click(screen.getByTestId('copy-create-if-not-exists'))
    await selectFromDropdown(user, 'copy-insert-mode', 'insertIgnore')
    await user.click(screen.getByTestId('copy-truncate'))
    await user.click(screen.getByTestId('copy-ignore-definer'))

    await user.click(screen.getByTestId('copy-submit-button'))

    expect(ipc.calls('start_copy_to_host')[0]).toMatchObject({
      params: {
        options: {
          copyStructure: true,
          copyData: true,
          dropIfExists: false,
          createIfNotExists: false,
          truncateBeforeInsert: true,
          insertMode: 'insertIgnore',
          ignoreDefiner: false,
        },
      },
    })
  })

  it('renders the failed status and an error toast when the job fails', async () => {
    const user = userEvent.setup()
    ipc.override('get_copy_progress', () => ({
      ...MOCK_PROGRESS_RUNNING,
      status: 'failed' as const,
      currentObject: 'orders',
      errorMessage: 'Target connection lost',
    }))

    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()

    await chooseTarget(user, 'target-profile', 'target_existing')
    await user.click(screen.getByTestId('copy-object-tables-users'))
    await user.click(screen.getByTestId('copy-submit-button'))

    const status = await screen.findByTestId('copy-status-error')
    expect(status).toHaveTextContent('Target connection lost')
    expect(screen.getByTestId('copy-progress-action')).toHaveTextContent('Close')
    await expectToast('error', 'Copy failed')
  })

  it('shows an error toast and resets when starting the copy fails', async () => {
    const user = userEvent.setup()
    ipc.override('start_copy_to_host', () => {
      throw new Error('boom')
    })

    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()

    await chooseTarget(user, 'target-profile', 'target_existing')
    await user.click(screen.getByTestId('copy-object-tables-users'))
    await user.click(screen.getByTestId('copy-submit-button'))

    await expectToast('error', 'Copy failed')
    // The submit controls return (no progress action) so the user can retry.
    expect(screen.getByTestId('copy-submit-button')).toBeInTheDocument()
  })

  it('surfaces a toast when cancelling the copy fails', async () => {
    const user = userEvent.setup()
    ipc.override('get_copy_progress', () => MOCK_PROGRESS_RUNNING)
    ipc.override('cancel_copy', () => {
      throw new Error('cancel exploded')
    })

    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()

    await chooseTarget(user, 'target-profile', 'target_existing')
    await user.click(screen.getByTestId('copy-object-tables-users'))
    await user.click(screen.getByTestId('copy-submit-button'))

    await screen.findByTestId('copy-progress')
    await user.click(screen.getByTestId('copy-progress-action'))

    await expectToast('error', 'Failed to cancel copy')
  })
})
