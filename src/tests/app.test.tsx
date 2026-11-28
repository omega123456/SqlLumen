import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'

import App from '../App'
import { ipc } from './ipc-mock'
import { clearWindowBackdrop } from './helpers/window-backdrop'
import { useConnectionStore } from '../stores/connection-store'
import { useSessionRestoreStore } from '../stores/session-restore-store'
import { useShortcutStore } from '../stores/shortcut-store'
import { useThemeStore } from '../stores/theme-store'
import { useUpdateStore } from '../stores/update-store'
import * as SchemaMetadataCacheModule from '../components/query-editor/schema-metadata-cache'

beforeEach(() => {
  act(() => {
    useConnectionStore.setState({
      activeConnections: {},
      activeTabId: null,
      error: null,
    })
    useThemeStore.setState({
      theme: 'light',
      resolvedTheme: 'light',
      initialize: vi.fn().mockResolvedValue(undefined),
      setTheme: vi.fn().mockResolvedValue(undefined),
    })
    useShortcutStore.setState({
      initializeFromBackend: vi.fn().mockResolvedValue(undefined),
    } as never)
    useSessionRestoreStore.setState({
      isRestoring: false,
      restoreError: null,
      restoreSession: vi.fn().mockResolvedValue(undefined),
    } as never)
    useConnectionStore.setState({
      setupEventListeners: vi.fn().mockResolvedValue(undefined),
    } as never)
    useUpdateStore.setState({
      startPeriodicCheck: vi.fn().mockResolvedValue(undefined),
      stopPeriodicCheck: vi.fn(),
      status: 'idle',
      availableVersion: null,
      downloadProgress: 0,
      errorMessage: null,
    })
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

    expect(startPeriodicCheck).toHaveBeenCalledTimes(1)

    unmount()
    expect(stopPeriodicCheck).toHaveBeenCalledTimes(1)
  })

  it('marks <html> with mica when the window got the Windows 11 backdrop', async () => {
    ipc.override('get_window_backdrop', () => 'mica')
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
    expect(ipc.calls('get_window_backdrop')).toHaveLength(1)
  })

  it('registers and cleans up the schema invalidation listener', async () => {
    const schemaUnlisten = vi.fn()
    const listenerSpy = vi
      .spyOn(SchemaMetadataCacheModule, 'setupSchemaInvalidationListener')
      .mockResolvedValue(schemaUnlisten)

    const { unmount } = render(<App />)

    await vi.waitFor(() => {
      expect(listenerSpy).toHaveBeenCalledTimes(1)
    })

    unmount()

    expect(schemaUnlisten).toHaveBeenCalledTimes(1)
  })
})
