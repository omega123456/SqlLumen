import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { UpdatesSettings } from '../../../../components/settings/UpdatesSettings'
import { useConnectionStore } from '../../../../stores/connection-store'
import { useSettingsStore } from '../../../../stores/settings-store'
import { useUpdateStore } from '../../../../stores/update-store'
import {
  makeActiveConnections,
  makeAvailableUpdate,
  mockDownloadAndInstall,
  mockRestartApp,
  resetUpdatesMocks,
  seedActiveWorkspaceWork,
  setReadyToFinishState,
} from './test-helpers'

describe('UpdatesSettings confirmations', () => {
  beforeEach(() => {
    resetUpdatesMocks()
  })

  it('shows confirmation dialog before download when active work exists', async () => {
    const user = userEvent.setup()
    useUpdateStore.setState(makeAvailableUpdate())
    useConnectionStore.setState({ activeConnections: makeActiveConnections(1) })

    render(<UpdatesSettings />)
    await user.click(screen.getByTestId('updates-download-button'))

    expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
    expect(screen.getByText('Download update?')).toBeInTheDocument()
    expect(screen.getByText(/1 active database connection/)).toBeInTheDocument()

    await user.click(screen.getByTestId('confirm-confirm-button'))
    await waitFor(() => {
      expect(mockDownloadAndInstall).toHaveBeenCalledExactlyOnceWith()
    })
  })

  it('skips confirmation dialog when no active work exists', async () => {
    const user = userEvent.setup()
    useUpdateStore.setState(makeAvailableUpdate())

    render(<UpdatesSettings />)
    await user.click(screen.getByTestId('updates-download-button'))

    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    expect(mockDownloadAndInstall).toHaveBeenCalledExactlyOnceWith()
  })

  it('shows restart confirmation before restarting on Windows when active work exists', async () => {
    const user = userEvent.setup()
    setReadyToFinishState('2.0.0', 'windows')
    useConnectionStore.setState({ activeConnections: makeActiveConnections(1) })

    render(<UpdatesSettings />)
    await screen.findByTestId('updates-app-version')
    await user.click(screen.getByTestId('updates-restart-button'))

    expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
    expect(screen.getByText('Restart app?')).toBeInTheDocument()

    await user.click(screen.getByTestId('confirm-confirm-button'))
    await waitFor(() => {
      expect(mockRestartApp).toHaveBeenCalledExactlyOnceWith()
    })
  })

  it('restarts immediately on Windows when no active work exists', async () => {
    const user = userEvent.setup()
    setReadyToFinishState('2.0.0', 'windows')

    render(<UpdatesSettings />)
    await user.click(await screen.findByTestId('updates-restart-button'))

    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    expect(mockRestartApp).toHaveBeenCalledExactlyOnceWith()
  })

  it('linux ready-to-finish restart button does not relaunch', async () => {
    const user = userEvent.setup()
    useSettingsStore.setState({
      settings: { 'updates.checkInterval': '1d' },
      pendingChanges: {},
      isLoading: false,
      isDirty: false,
      activeSection: 'updates',
      isDialogOpen: true,
      dialogSection: 'updates',
    })
    setReadyToFinishState('2.0.0', 'linux')

    render(<UpdatesSettings />)
    await screen.findByTestId('updates-app-version')
    await user.click(screen.getByTestId('updates-restart-button'))

    expect(mockRestartApp).not.toHaveBeenCalled()
    expect(useSettingsStore.getState().isDialogOpen).toBe(false)
  })

  it('lists running queries and unsaved workspace work in the confirmation dialog', async () => {
    const user = userEvent.setup()
    seedActiveWorkspaceWork()

    render(<UpdatesSettings />)
    await user.click(await screen.findByTestId('updates-download-button'))

    expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
    expect(screen.getByText(/2 active database connections/)).toBeInTheDocument()
    expect(screen.getByText(/1 running query/)).toBeInTheDocument()
    expect(screen.getByText(/4 unsaved tabs/)).toBeInTheDocument()
  })
})
