import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SnapshotDialog } from '../../../components/dialogs/SnapshotDialog'
import { useSnapshotStore } from '../../../stores/snapshot-store'
import { useConnectionStore } from '../../../stores/connection-store'
import {
  MANUAL_SNAPSHOT_ID,
  ON_CLOSE_SNAPSHOT_ID,
  SNAPSHOT_FIXTURES,
} from './SnapshotDialog.fixtures'

function setStore(overrides: Partial<ReturnType<typeof useSnapshotStore.getState>>) {
  act(() => {
    useSnapshotStore.setState({ ...overrides })
  })
}

let createManualSnapshot: () => Promise<void>
let restoreSnapshot: (id: number) => Promise<void>
let deleteSnapshot: (id: number) => Promise<void>

beforeEach(() => {
  createManualSnapshot = vi.fn(() => Promise.resolve())
  restoreSnapshot = vi.fn((_id: number) => Promise.resolve())
  deleteSnapshot = vi.fn((_id: number) => Promise.resolve())

  act(() => {
    useSnapshotStore.setState({
      snapshots: SNAPSHOT_FIXTURES,
      isDialogOpen: true,
      isLoading: false,
      selectedSnapshotId: null,
      isBusy: false,
      createManualSnapshot: createManualSnapshot,
      restoreSnapshot: restoreSnapshot,
      deleteSnapshot: deleteSnapshot,
    })
    useConnectionStore.setState({})
  })
  vi.spyOn(useConnectionStore.getState(), 'connectionsWithUnsavedEdits').mockReturnValue([])
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('SnapshotDialog', () => {
  it('renders snapshot rows with timestamp, trigger chip, counts and breakdown', () => {
    render(<SnapshotDialog />)

    const row = screen.getByTestId('snapshot-row-2')
    expect(within(row).getByText('Jun 5, 2026 · 14:32')).toBeInTheDocument()
    expect(within(row).getByText('Manual')).toBeInTheDocument()
    expect(within(row).getByText('3 connections · 7 tabs')).toBeInTheDocument()
    expect(within(row).getByText('ProdDB: 4 · Staging: 2 · Analytics: 1')).toBeInTheDocument()
  })

  it('disables Restore until a row is selected and enables it after selection', async () => {
    const user = userEvent.setup()
    render(<SnapshotDialog />)

    expect(screen.getByTestId('snapshot-restore-button')).toBeDisabled()

    await user.click(screen.getByTestId('snapshot-row-2'))

    expect(useSnapshotStore.getState().selectedSnapshotId).toBe(MANUAL_SNAPSHOT_ID)
  })

  it('runs the create confirmation flow', async () => {
    const user = userEvent.setup()
    render(<SnapshotDialog />)

    await user.click(screen.getByTestId('snapshot-create-button'))
    expect(await screen.findByTestId('confirm-dialog')).toBeInTheDocument()

    await user.click(screen.getByTestId('confirm-confirm-button'))

    await waitFor(() => expect(createManualSnapshot).toHaveBeenCalledExactlyOnceWith())
  })

  it('runs the restore confirmation flow with the standard warning', async () => {
    const user = userEvent.setup()
    setStore({ selectedSnapshotId: MANUAL_SNAPSHOT_ID })
    render(<SnapshotDialog />)

    await user.click(screen.getByTestId('snapshot-restore-button'))

    expect(await screen.findByTestId('confirm-dialog')).toBeInTheDocument()
    expect(
      screen.getByText('Your current session is saved as a snapshot first, then closed.')
    ).toBeInTheDocument()

    await user.click(screen.getByTestId('confirm-confirm-button'))
    await waitFor(() => expect(restoreSnapshot).toHaveBeenCalledWith(MANUAL_SNAPSHOT_ID))
  })

  it('shows the unsaved-changes line when connections have unsaved edits', async () => {
    vi.spyOn(useConnectionStore.getState(), 'connectionsWithUnsavedEdits').mockReturnValue([
      'a',
      'b',
    ])
    const user = userEvent.setup()
    setStore({ selectedSnapshotId: MANUAL_SNAPSHOT_ID })
    render(<SnapshotDialog />)

    await user.click(screen.getByTestId('snapshot-restore-button'))

    expect(
      await screen.findByText('2 connections have unsaved changes that will be lost.')
    ).toBeInTheDocument()
  })

  it('omits the unsaved-changes line when there are no unsaved edits', async () => {
    const user = userEvent.setup()
    setStore({ selectedSnapshotId: MANUAL_SNAPSHOT_ID })
    render(<SnapshotDialog />)

    await user.click(screen.getByTestId('snapshot-restore-button'))

    await screen.findByTestId('confirm-dialog')
    expect(screen.queryByText(/unsaved changes that will be lost/)).not.toBeInTheDocument()
  })

  it('runs the delete confirmation flow from a row', async () => {
    const user = userEvent.setup()
    render(<SnapshotDialog />)

    await user.click(screen.getByTestId('snapshot-delete-2'))
    expect(await screen.findByTestId('confirm-dialog')).toBeInTheDocument()

    await user.click(screen.getByTestId('confirm-confirm-button'))
    await waitFor(() => expect(deleteSnapshot).toHaveBeenCalledWith(MANUAL_SNAPSHOT_ID))
  })

  it('renders the empty state when there are no snapshots', () => {
    setStore({ snapshots: [] })
    render(<SnapshotDialog />)

    expect(screen.getByText('No snapshots yet.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /create your first snapshot/i })).toBeInTheDocument()
  })

  it('moves selection with arrow keys', async () => {
    render(<SnapshotDialog />)

    const listbox = screen.getByRole('listbox', { name: 'Session snapshots' })

    listbox.focus()
    fireEvent.keyDown(listbox, { key: 'ArrowDown' })
    await waitFor(() =>
      expect(useSnapshotStore.getState().selectedSnapshotId).toBe(MANUAL_SNAPSHOT_ID)
    )

    listbox.focus()
    fireEvent.keyDown(listbox, { key: 'ArrowDown' })
    await waitFor(() =>
      expect(useSnapshotStore.getState().selectedSnapshotId).toBe(ON_CLOSE_SNAPSHOT_ID)
    )

    listbox.focus()
    fireEvent.keyDown(listbox, { key: 'ArrowUp' })
    await waitFor(() =>
      expect(useSnapshotStore.getState().selectedSnapshotId).toBe(MANUAL_SNAPSHOT_ID)
    )
  })

  it('gives each per-row delete button a row-specific aria-label', () => {
    render(<SnapshotDialog />)

    expect(
      screen.getByRole('button', { name: 'Delete snapshot from Jun 5, 2026 · 14:32' })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Delete snapshot from Jun 4, 2026 · 18:11' })
    ).toBeInTheDocument()
  })
})
