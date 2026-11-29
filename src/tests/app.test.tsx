import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'

import App from '../App'
import { ipc } from './ipc-mock'
import { resetConnectionStore } from './helpers/connection-test-utils'
import { clearWindowBackdrop } from './helpers/window-backdrop'
import { useConnectionStore } from '../stores/connection-store'
import { useSessionRestoreStore } from '../stores/session-restore-store'
import { useShortcutStore } from '../stores/shortcut-store'
import { useThemeStore } from '../stores/theme-store'
import { useUpdateStore } from '../stores/update-store'
import * as SchemaMetadataCacheModule from '../components/query-editor/schema-metadata-cache'

const GET_WINDOW_BACKDROP_COMMAND = 'get_window_backdrop'

function noopAsync(): () => Promise<void> {
  return vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
}

function resetAppStores(): void {
  resetConnectionStore()
  useConnectionStore.setState({
    setupEventListeners: vi
      .fn<() => Promise<(() => void) | undefined>>()
      .mockResolvedValue(undefined),
  })
  useThemeStore.setState({
    theme: 'light',
    resolvedTheme: 'light',
    initialize: noopAsync(),
    setTheme: vi.fn<(theme: 'light' | 'dark' | 'system') => Promise<void>>().mockResolvedValue(),
  })
  useShortcutStore.setState({
    initializeFromBackend: noopAsync(),
  })
  useSessionRestoreStore.setState({
    ...useSessionRestoreStore.getInitialState(),
    restoreSession: noopAsync(),
  })
  useUpdateStore.setState({
    ...useUpdateStore.getInitialState(),
    startPeriodicCheck: noopAsync(),
    stopPeriodicCheck: vi.fn(),
  })
}

beforeEach(() => {
  act(() => {
    resetAppStores()
  })
})

afterEach(() => {
  clearWindowBackdrop()
})

describe('App', () => {
  it('renders the application layout', () => {
    render(<App />)
    expect(screen.getByText('Ready')).toBeInTheDocument()
  })

  it('starts periodic update checks on mount and stops them on unmount', () => {
    const startPeriodicCheck = vi.fn().mockResolvedValue(undefined)
    const stopPeriodicCheck = vi.fn()

    act(() => {
      useUpdateStore.setState({
        startPeriodicCheck,
        stopPeriodicCheck,
      })
    })

    const { unmount } = render(<App />)

    expect(startPeriodicCheck).toHaveBeenCalledExactlyOnceWith()

    unmount()
    expect(stopPeriodicCheck).toHaveBeenCalledExactlyOnceWith()
  })

  it('marks <html> with mica when the window got the Windows 11 backdrop', async () => {
    ipc.override(GET_WINDOW_BACKDROP_COMMAND, () => 'mica')
    render(<App />)
    await vi.waitFor(() => {
      expect(document.documentElement).toHaveAttribute('data-backdrop', 'mica')
    })
  })

  it('keeps <html> solid when the backdrop is solid', async () => {
    render(<App />)
    await vi.waitFor(() => {
      expect(document.documentElement).toHaveAttribute('data-backdrop', 'solid')
    })
    expect(ipc.calls(GET_WINDOW_BACKDROP_COMMAND)).toEqual([{}])
  })

  it('registers and cleans up the schema invalidation listener', async () => {
    const schemaUnlisten = vi.fn()
    const listenerSpy = vi
      .spyOn(SchemaMetadataCacheModule, 'setupSchemaInvalidationListener')
      .mockResolvedValue(schemaUnlisten)

    const { unmount } = render(<App />)

    await vi.waitFor(() => {
      expect(listenerSpy).toHaveBeenCalledExactlyOnceWith()
    })

    unmount()

    expect(schemaUnlisten).toHaveBeenCalledExactlyOnceWith()
  })
})
