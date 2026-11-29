import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { tauriTestWindow } from '../../helpers/tauri-window-test-utils'
import { requireDefined } from '../../helpers/assertion-utils'
import {
  _setLoadTauriWindowApiForTests,
  registerCloseHandler,
  registerPreCloseHook,
  SESSION_AUTOSAVE_INTERVAL_MS,
  useSessionRestoreStore,
} from '../../../stores/session-restore-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { useQueryStore } from '../../../stores/query-store'
import {
  SESSION_STATE_KEY,
  SESSION_ONE_ID,
  seedActiveSession,
  overrideSessionCommands,
  ensureMockTauriInternals,
  setUpSessionRestoreTest,
  cleanUpSessionRestoreTest,
} from './test-helpers'

type CloseRequestHandler = (event: { preventDefault: () => void }) => Promise<void> | void

interface FakeTauriWindow {
  destroy: () => Promise<void>
  registeredCloseHandler: () => CloseRequestHandler
}

function installFakeTauriWindow(
  destroy: () => Promise<void> = vi.fn(async () => undefined)
): FakeTauriWindow {
  const registration: { handler: CloseRequestHandler | null } = { handler: null }
  _setLoadTauriWindowApiForTests(async () => ({
    getCurrentWindow: () => ({
      onCloseRequested: async (handler: CloseRequestHandler) => {
        registration.handler = handler
      },
      destroy: destroy,
    }),
  }))
  return {
    destroy: destroy,
    registeredCloseHandler: () => requireDefined(registration.handler, 'close handler'),
  }
}

beforeEach(() => {
  setUpSessionRestoreTest()
})
afterEach(() => {
  cleanUpSessionRestoreTest()
})

describe('registerCloseHandler', () => {
  it('returns immediately when __TAURI_INTERNALS__ is absent or null', async () => {
    await expect(registerCloseHandler()).resolves.toBeUndefined()

    tauriTestWindow().__TAURI_INTERNALS__ = undefined
    await expect(registerCloseHandler()).resolves.toBeUndefined()
  })

  it('destroys the window without replacing the saved session when restore is incomplete', async () => {
    const { destroy, registeredCloseHandler } = installFakeTauriWindow()
    let sessionWrites = 0
    overrideSessionCommands({
      set_setting: (args) => {
        if (args?.key === SESSION_STATE_KEY) sessionWrites += 1
        return null
      },
    })
    useSessionRestoreStore.setState({ hasIncompleteRestore: true })
    ensureMockTauriInternals()

    await registerCloseHandler()
    const invokeCloseHandler = registeredCloseHandler()
    await invokeCloseHandler({ preventDefault: vi.fn() })

    expect(sessionWrites).toBe(0)
    expect(destroy).toHaveBeenCalledOnce()
  })

  it('auto-saves the current session every 5 minutes', async () => {
    vi.useFakeTimers()

    const savedTabLabels: string[] = []
    overrideSessionCommands({
      set_setting: (args) => {
        if (args?.key === SESSION_STATE_KEY) {
          const parsed = JSON.parse(String(args.value)) as {
            connections: Array<{ tabs: Array<{ label?: string }> }>
          }
          savedTabLabels.push(parsed.connections[0].tabs[0].label ?? '')
        }
        return null
      },
    })

    seedActiveSession(SESSION_ONE_ID)
    useWorkspaceStore.getState().openQueryTab(SESSION_ONE_ID, 'Autosaved Query')

    await registerCloseHandler()
    await registerCloseHandler()

    await vi.advanceTimersByTimeAsync(SESSION_AUTOSAVE_INTERVAL_MS - 1)
    expect(savedTabLabels).toEqual([])

    await vi.advanceTimersByTimeAsync(1)
    expect(savedTabLabels).toEqual(['Autosaved Query'])

    await vi.advanceTimersByTimeAsync(SESSION_AUTOSAVE_INTERVAL_MS)
    expect(savedTabLabels).toEqual(['Autosaved Query', 'Autosaved Query'])
  })

  it('does not run the five-minute autosave while restoration is incomplete', async () => {
    vi.useFakeTimers()
    let saveCount = 0
    overrideSessionCommands({
      set_setting: (args) => {
        if (args?.key === SESSION_STATE_KEY) saveCount += 1
        return null
      },
    })
    useSessionRestoreStore.setState({ hasIncompleteRestore: true })

    await registerCloseHandler()
    await vi.advanceTimersByTimeAsync(SESSION_AUTOSAVE_INTERVAL_MS)

    expect(saveCount).toBe(0)
  })

  it('saves the current session before destroying the window on close', async () => {
    let saveCount = 0
    const { destroy, registeredCloseHandler } = installFakeTauriWindow()

    overrideSessionCommands({
      set_setting: (args) => {
        if (args?.key === SESSION_STATE_KEY) saveCount++
        return null
      },
    })

    seedActiveSession(SESSION_ONE_ID)
    useWorkspaceStore.getState().openQueryTab(SESSION_ONE_ID, 'Close Save Query')
    ensureMockTauriInternals()

    await registerCloseHandler()

    expect(registeredCloseHandler()).toBeTypeOf('function')

    const preventDefault = vi.fn()
    const invokeCloseHandler = registeredCloseHandler()
    await invokeCloseHandler({ preventDefault: preventDefault })

    expect(preventDefault).toHaveBeenCalledExactlyOnceWith()
    expect(saveCount).toBe(1)
    expect(destroy).toHaveBeenCalledExactlyOnceWith()
  })

  it('does not destroy the window when close-time session save fails', async () => {
    const { destroy, registeredCloseHandler } = installFakeTauriWindow()

    overrideSessionCommands({
      set_setting: (args) => {
        if (args?.key === SESSION_STATE_KEY) throw new Error('Disk full')
        return null
      },
    })

    seedActiveSession('session-1')
    useWorkspaceStore.getState().openQueryTab('session-1', 'Close Save Query')
    ensureMockTauriInternals()

    await registerCloseHandler()

    const invokeCloseHandler = registeredCloseHandler()

    await invokeCloseHandler({ preventDefault: vi.fn() })

    expect(destroy).not.toHaveBeenCalled()
  })

  it('persists the latest snapshot on close when an autosave is already in flight', async () => {
    vi.useFakeTimers()

    const savedStates: Array<{ connections: Array<{ tabs: Array<{ sql?: string }> }> }> = []
    let resolveFirstSave: (() => void) | null = null
    let saveCount = 0
    const { destroy, registeredCloseHandler } = installFakeTauriWindow()

    overrideSessionCommands({
      set_setting: (args) => {
        if (args?.key !== SESSION_STATE_KEY) return null
        saveCount++
        savedStates.push(
          JSON.parse(String(args.value)) as {
            connections: Array<{ tabs: Array<{ sql?: string }> }>
          }
        )
        if (saveCount === 1) {
          return new Promise((resolve) => {
            resolveFirstSave = () => resolve(null)
          })
        }
        return null
      },
    })

    seedActiveSession('session-1')

    const tabId = useWorkspaceStore.getState().openQueryTab('session-1', 'Close Save Query')
    useQueryStore.getState().setContent(tabId, 'SELECT 1')
    ensureMockTauriInternals()

    await registerCloseHandler()

    await vi.advanceTimersByTimeAsync(SESSION_AUTOSAVE_INTERVAL_MS)
    expect(saveCount).toBe(1)

    useQueryStore.getState().setContent(tabId, 'SELECT 2')

    const invokeCloseHandler = registeredCloseHandler()

    const closePromise = Promise.resolve(invokeCloseHandler({ preventDefault: vi.fn() }))
    expect(destroy).not.toHaveBeenCalled()

    if (!resolveFirstSave) {
      throw new Error('Expected first save to be pending')
    }
    const releaseFirstSave: () => void = resolveFirstSave
    releaseFirstSave()

    await closePromise

    expect(savedStates.map((state) => state.connections[0].tabs[0].sql)).toEqual([
      'SELECT 1',
      'SELECT 2',
    ])
    expect(destroy).toHaveBeenCalledExactlyOnceWith()
  })
})

describe('useSessionRestoreStore — pre-close hooks', () => {
  it('awaits registered pre-close hooks before destroying the window', async () => {
    const calls: string[] = []
    const destroy = vi.fn(async () => {
      calls.push('destroy')
    })
    const { registeredCloseHandler } = installFakeTauriWindow(destroy)

    overrideSessionCommands({
      set_setting: (args) => {
        if (args?.key === SESSION_STATE_KEY) calls.push('save')
        return null
      },
    })

    registerPreCloseHook(async () => {
      calls.push('hook')
    })
    ensureMockTauriInternals()

    await registerCloseHandler()
    const invokeCloseHandler = registeredCloseHandler()
    await invokeCloseHandler({ preventDefault: vi.fn() })

    expect(calls).toEqual(['save', 'hook', 'destroy'])
    expect(destroy).toHaveBeenCalledExactlyOnceWith()
  })

  it('still destroys the window when a pre-close hook throws', async () => {
    const { destroy, registeredCloseHandler } = installFakeTauriWindow()

    registerPreCloseHook(async () => {
      throw new Error('hook boom')
    })
    ensureMockTauriInternals()

    await registerCloseHandler()
    const invokeCloseHandler = registeredCloseHandler()
    await invokeCloseHandler({ preventDefault: vi.fn() })

    expect(destroy).toHaveBeenCalledExactlyOnceWith()
  })
})
