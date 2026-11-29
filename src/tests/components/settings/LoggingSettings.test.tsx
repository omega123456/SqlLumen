import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LoggingSettings } from '../../../components/settings/LoggingSettings'
import { useSettingsStore } from '../../../stores/settings-store'
import { silenceConsole } from '../../helpers/console-test-utils'
import { resetSettingsStore } from '../../helpers/settings-test-utils'
import { ipc } from '../../ipc-mock'
import { DEFAULT_APP_INFO } from '../../helpers/shared-ipc-fixtures'

describe('LoggingSettings', () => {
  beforeEach(() => {
    resetSettingsStore()
    useSettingsStore.setState({ activeSection: 'logging' })
  })

  it('renders app info, the current log level, and the embedded log viewer', async () => {
    render(<LoggingSettings />)

    expect(await screen.findByText(DEFAULT_APP_INFO.appVersion)).toBeInTheDocument()
    expect(screen.getByTestId('settings-log-level-dropdown')).toHaveTextContent('Info')
    expect(screen.getByTestId('log-viewer')).toBeInTheDocument()
    expect(screen.getByTestId('log-viewer-count-summary')).toHaveTextContent('1-2 of 2')
    expect(screen.queryByTestId('settings-log-dir')).not.toBeInTheDocument()
  })

  it('disables the log level dropdown when RUST_LOG overrides settings', async () => {
    ipc.override('get_app_info', () => ({ ...DEFAULT_APP_INFO, rustLogOverride: true }))

    render(<LoggingSettings />)

    expect(await screen.findByTestId('settings-rust-log-override')).toBeInTheDocument()
    expect(screen.getByTestId('settings-log-level-dropdown')).toBeDisabled()
    expect(screen.getByTestId('log-viewer')).toBeInTheDocument()
  })

  it('updates the pending log level when a new option is selected', async () => {
    const user = userEvent.setup()
    render(<LoggingSettings />)

    await screen.findByText(DEFAULT_APP_INFO.appVersion)
    await user.click(screen.getByTestId('settings-log-level-dropdown'))
    await user.click(screen.getByTestId('settings-log-level-dropdown-option-debug'))

    expect(useSettingsStore.getState().pendingChanges['log.level']).toBe('debug')
  })

  it('keeps placeholders and logs when app info loading fails', async () => {
    ipc.override('get_app_info', () => {
      throw new Error('boom')
    })
    render(<LoggingSettings />)

    await waitFor(() => {
      const logCalls = ipc.payloads<Record<string, unknown>>('log_frontend')
      const matched = logCalls.some(
        (args) =>
          args.level === 'error' &&
          typeof args.message === 'string' &&
          args.message.includes('[settings] Failed to load app info:')
      )
      expect(matched).toBe(true)
    })

    expect(screen.getByText('...')).toBeInTheDocument()
    expect(screen.getByTestId('log-viewer')).toBeInTheDocument()
  })

  it('suppresses console.error for expected IPC failures', async () => {
    silenceConsole('error')
    ipc.override('get_app_info', () => {
      throw new Error('boom')
    })
    render(<LoggingSettings />)

    await waitFor(() => {
      expect(screen.getByText('...')).toBeInTheDocument()
    })
  })

  it('opens the export dialog from the embedded log viewer', async () => {
    const user = userEvent.setup()
    render(<LoggingSettings />)

    await screen.findByText(DEFAULT_APP_INFO.appVersion)
    await user.click(screen.getByTestId('log-viewer-export'))

    expect(screen.getByTestId('log-export-dialog')).toBeInTheDocument()
  })
})
