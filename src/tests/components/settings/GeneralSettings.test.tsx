import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { GeneralSettings } from '../../../components/settings/GeneralSettings'
import { useSettingsStore } from '../../../stores/settings-store'
import { currentTheme } from '../../../lib/theme-tokens'
import { useThemeStore } from '../../../stores/theme-store'
import { useZoomStore } from '../../../stores/zoom-store'
import { checkboxIn } from '../../helpers/dom-test-utils'
import { resetSettingsStore } from '../../helpers/settings-test-utils'

const DEFAULT_CONNECTION_TIMEOUT_SECONDS = 10
const DEFAULT_KEEPALIVE_SECONDS = 60
const PENDING_CONNECTION_TIMEOUT_SECONDS = 25
const PENDING_KEEPALIVE_SECONDS = 120
const DEFAULT_ZOOM_LEVEL = 100
const SELECTED_ZOOM_LEVEL = 125

describe('GeneralSettings', () => {
  beforeEach(() => {
    resetSettingsStore()
    useThemeStore.setState({ theme: 'system', resolvedTheme: 'light', _previewSnapshot: null })
    useZoomStore.setState({ zoomLevel: DEFAULT_ZOOM_LEVEL, previewSnapshot: null })
    document.documentElement.classList.remove('dark')
  })

  it('renders the general settings defaults', () => {
    render(<GeneralSettings />)

    expect(screen.getByTestId('settings-general')).toBeInTheDocument()
    expect(screen.getByTestId('settings-theme-dropdown')).toHaveTextContent('System')
    expect(checkboxIn('settings-session-restore')).toBeChecked()
    expect(screen.getByTestId('settings-connection-timeout')).toHaveValue(
      DEFAULT_CONNECTION_TIMEOUT_SECONDS
    )
    expect(screen.getByTestId('settings-keepalive')).toHaveValue(DEFAULT_KEEPALIVE_SECONDS)
  })

  it('uses pending values when present', () => {
    useSettingsStore.setState({
      pendingChanges: {
        theme: 'dark',
        'session.restore': 'false',
        'connection.defaultTimeout': String(PENDING_CONNECTION_TIMEOUT_SECONDS),
        'connection.defaultKeepalive': String(PENDING_KEEPALIVE_SECONDS),
      },
      isDirty: true,
    })

    render(<GeneralSettings />)

    expect(screen.getByTestId('settings-theme-dropdown')).toHaveTextContent('Dark')
    expect(checkboxIn('settings-session-restore')).not.toBeChecked()
    expect(screen.getByTestId('settings-connection-timeout')).toHaveValue(
      PENDING_CONNECTION_TIMEOUT_SECONDS
    )
    expect(screen.getByTestId('settings-keepalive')).toHaveValue(PENDING_KEEPALIVE_SECONDS)
  })

  it('updates theme pending state and previews the selected theme', async () => {
    const user = userEvent.setup()
    render(<GeneralSettings />)

    await user.click(screen.getByTestId('settings-theme-dropdown'))
    await user.click(screen.getByTestId('settings-theme-dropdown-option-dark'))

    expect(useSettingsStore.getState().pendingChanges.theme).toBe('dark')
    expect(useThemeStore.getState().theme).toBe('system')
    expect(useThemeStore.getState().resolvedTheme).toBe('dark')
    expect(useThemeStore.getState()._previewSnapshot).toBe('system')
    expect(currentTheme()).toBe('dark')
  })

  it('updates the session restore toggle and numeric defaults', async () => {
    const user = userEvent.setup()
    render(<GeneralSettings />)

    const sessionRestore = checkboxIn('settings-session-restore')
    const connectionTimeout = screen.getByTestId<HTMLInputElement>('settings-connection-timeout')
    const keepalive = screen.getByTestId<HTMLInputElement>('settings-keepalive')

    await user.click(sessionRestore)
    await user.clear(connectionTimeout)
    await user.type(connectionTimeout, '30')
    await user.clear(keepalive)
    await user.type(keepalive, '90')

    expect(useSettingsStore.getState().pendingChanges['session.restore']).toBe('false')
    expect(useSettingsStore.getState().pendingChanges['connection.defaultTimeout']).toBe('30')
    expect(useSettingsStore.getState().pendingChanges['connection.defaultKeepalive']).toBe('90')
  })

  it('renders the zoom dropdown with all 9 options', async () => {
    const user = userEvent.setup()
    render(<GeneralSettings />)

    const zoomDropdown = screen.getByTestId('settings-zoom-dropdown')
    expect(zoomDropdown).toHaveTextContent('100% (Default)')

    await user.click(zoomDropdown)

    const expectedLabels = [
      '70%',
      '80%',
      '90%',
      '100% (Default)',
      '110%',
      '125%',
      '150%',
      '175%',
      '200%',
    ]
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(
      expectedLabels
    )
  })

  it('changing zoom calls setPendingChange and previewZoom', async () => {
    const user = userEvent.setup()
    render(<GeneralSettings />)

    await user.click(screen.getByTestId('settings-zoom-dropdown'))
    await user.click(screen.getByTestId('settings-zoom-dropdown-option-125'))

    expect(useSettingsStore.getState().pendingChanges['appearance.zoom']).toBe('125')
    expect(useZoomStore.getState().zoomLevel).toBe(SELECTED_ZOOM_LEVEL)
    expect(useZoomStore.getState().previewSnapshot).toBe(DEFAULT_ZOOM_LEVEL)
  })

  it('renders snapshot frequency and keep dropdowns with current values', () => {
    render(<GeneralSettings />)

    expect(screen.getByTestId('settings-snapshot-frequency-dropdown')).toHaveTextContent('Daily')
    expect(screen.getByTestId('settings-snapshot-keep-dropdown')).toHaveTextContent('10')
  })

  it('changing snapshot frequency dispatches setPendingChange', async () => {
    const user = userEvent.setup()
    render(<GeneralSettings />)

    await user.click(screen.getByTestId('settings-snapshot-frequency-dropdown'))
    await user.click(screen.getByTestId('settings-snapshot-frequency-dropdown-option-weekly'))

    expect(useSettingsStore.getState().pendingChanges['snapshots.frequency']).toBe('weekly')
  })

  it('changing snapshots to keep dispatches setPendingChange', async () => {
    const user = userEvent.setup()
    render(<GeneralSettings />)

    await user.click(screen.getByTestId('settings-snapshot-keep-dropdown'))
    await user.click(screen.getByTestId('settings-snapshot-keep-dropdown-option-50'))

    expect(useSettingsStore.getState().pendingChanges['snapshots.keep']).toBe('50')
  })

  it('shows the current effective zoom value from settings', () => {
    useSettingsStore.setState({
      pendingChanges: { 'appearance.zoom': '150' },
      isDirty: true,
    })

    render(<GeneralSettings />)

    expect(screen.getByTestId('settings-zoom-dropdown')).toHaveTextContent('150%')
  })
})
