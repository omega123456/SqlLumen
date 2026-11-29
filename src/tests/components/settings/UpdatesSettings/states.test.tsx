import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { UpdatesSettings } from '../../../../components/settings/UpdatesSettings'
import { useSettingsStore } from '../../../../stores/settings-store'
import { useUpdateStore } from '../../../../stores/update-store'
import { ipc } from '../../../ipc-mock'
import { DEFAULT_APP_INFO } from '../../../helpers/shared-ipc-fixtures'
import { INSTALLING_UPDATE_FIXTURE } from './UpdatesSettings.fixtures'
import {
  makeAvailableUpdate,
  mockCheckForUpdate,
  resetUpdatesMocks,
  setReadyToFinishState,
} from './test-helpers'

describe('UpdatesSettings states', () => {
  beforeEach(() => {
    resetUpdatesMocks()
  })

  it('renders idle state with Check for Updates button', async () => {
    render(<UpdatesSettings />)

    await waitFor(() => {
      expect(screen.getByTestId('updates-app-version')).toHaveTextContent(
        DEFAULT_APP_INFO.appVersion
      )
    })
    expect(screen.getByTestId('updates-check-button')).toHaveTextContent('Check for Updates')
  })

  it('renders checking state with disabled button', async () => {
    useUpdateStore.setState({ status: 'checking' })
    render(<UpdatesSettings />)
    await screen.findByTestId('updates-app-version')
    expect(screen.getByTestId('updates-checking-button')).toBeDisabled()
  })

  it('renders up-to-date state', async () => {
    useUpdateStore.setState({ status: 'up-to-date' })
    render(<UpdatesSettings />)
    await screen.findByTestId('updates-app-version')
    expect(screen.getByTestId('updates-up-to-date')).toHaveTextContent("You're up to date")
  })

  it('renders available state with version and Download Update button', async () => {
    useUpdateStore.setState(makeAvailableUpdate())
    render(<UpdatesSettings />)
    await screen.findByTestId('updates-app-version')
    expect(screen.getByTestId('updates-available-card')).toHaveTextContent(
      'Version 2.0.0 is available'
    )
    expect(screen.getByTestId('updates-download-button')).toHaveTextContent('Download update')
  })

  it('renders installing state with progress bar and percentage', async () => {
    useUpdateStore.setState(INSTALLING_UPDATE_FIXTURE)
    render(<UpdatesSettings />)
    await screen.findByTestId('updates-app-version')
    expect(screen.getByTestId('updates-installing-card')).toHaveTextContent(
      'Downloading version 2.0.0'
    )
    expect(screen.getByTestId('updates-installing-card')).toHaveTextContent('Downloading update')
    expect(screen.getByTestId('updates-installing-card')).not.toHaveTextContent('Preparing restart')
    expect(screen.getByTestId('updates-progress-text')).toHaveTextContent('42%')
  })

  it.each([
    {
      platform: 'windows',
      expectedTitle: 'Update downloaded',
      expectedMessage: 'Restart SqlLumen to finish installing version 2.0.0.',
      expectedButton: 'Restart app',
    },
    {
      platform: 'linux',
      expectedTitle: 'Restart required',
      expectedMessage: 'Quit and reopen SqlLumen to finish installing version 2.0.0.',
      expectedButton: 'Got it',
    },
  ] as const)(
    'renders ready-to-finish state for $platform',
    async ({ platform, expectedTitle, expectedMessage, expectedButton }) => {
      setReadyToFinishState('2.0.0', platform)

      render(<UpdatesSettings />)

      await screen.findByTestId('updates-app-version')
      expect(screen.getByTestId('updates-ready-card')).toHaveTextContent(expectedTitle)
      expect(screen.getByTestId('updates-ready-message')).toHaveTextContent(expectedMessage)
      expect(screen.getByTestId('updates-restart-button')).toHaveTextContent(expectedButton)
      if (platform === 'windows') {
        expect(screen.getByTestId('updates-later-button')).toHaveTextContent('Later')
      }
    }
  )

  it('renders restart error while keeping ready-to-finish actions visible', async () => {
    setReadyToFinishState('2.0.0', 'windows')
    useUpdateStore.setState({ errorMessage: 'restart failed' })

    render(<UpdatesSettings />)

    await screen.findByTestId('updates-app-version')
    expect(screen.getByTestId('updates-ready-error')).toHaveTextContent(
      'Restart failed: restart failed'
    )
    expect(screen.getByTestId('updates-restart-button')).toHaveTextContent('Restart app')
  })

  it('renders error state with Try Again button', async () => {
    useUpdateStore.setState({ status: 'error', errorMessage: 'network down' })
    render(<UpdatesSettings />)
    await screen.findByTestId('updates-app-version')
    expect(screen.getByTestId('updates-error-state')).toHaveTextContent('network down')
    expect(screen.getByTestId('updates-try-again-button')).toHaveTextContent('Try again')
  })

  it('manual check button triggers a manual update check from idle state', async () => {
    const user = userEvent.setup()
    render(<UpdatesSettings />)

    await user.click(await screen.findByTestId('updates-check-button'))

    expect(mockCheckForUpdate).toHaveBeenCalledWith(true)
  })

  it('try again button triggers a manual update check from error state', async () => {
    const user = userEvent.setup()
    useUpdateStore.setState({ status: 'error', errorMessage: 'network down' })

    render(<UpdatesSettings />)

    await user.click(await screen.findByTestId('updates-try-again-button'))

    expect(mockCheckForUpdate).toHaveBeenCalledWith(true)
  })

  it('shows unavailable app version and logs when app info loading fails', async () => {
    ipc.override('get_app_info', () => {
      throw new Error('boom')
    })

    render(<UpdatesSettings />)

    expect(await screen.findByTestId('updates-app-version')).toHaveTextContent('Unavailable')
    await waitFor(() => {
      const logCalls = ipc.payloads<Record<string, unknown>>('log_frontend')
      const matched = logCalls.some(
        (args) =>
          args.level === 'error' &&
          typeof args.message === 'string' &&
          args.message.includes('Failed to load app version')
      )
      expect(matched).toBe(true)
    })
  })

  it('check interval dropdown updates pendingChanges', async () => {
    const user = userEvent.setup()
    render(<UpdatesSettings />)

    await user.click(screen.getByTestId('settings-updates-check-interval'))
    await user.click(screen.getByRole('option', { name: 'Every 5 hours' }))

    expect(useSettingsStore.getState().pendingChanges['updates.checkInterval']).toBe('5h')
  })

  it('version display shows app info version', async () => {
    render(<UpdatesSettings />)
    expect(await screen.findByTestId('updates-app-version')).toHaveTextContent(
      DEFAULT_APP_INFO.appVersion
    )
  })
})
