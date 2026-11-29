import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act } from '@testing-library/react'
import { ipc } from '../../ipc-mock'
import { makeActiveConnection, makeSavedConnection } from '../../helpers/connection-test-utils'
import { useSnapshotStore } from '../../../stores/snapshot-store'
import { useConnectionStore } from '../../../stores/connection-store'
import { useSessionRestoreStore } from '../../../stores/session-restore-store'
import { useToastStore } from '../../../stores/toast-store'
import {
  PROD_PROFILE_ID,
  PROD_SESSION_ID,
  RECOVERED_PROD_SESSION_ID,
  RESTORE_SNAPSHOT_STATE,
  RESTORE_SNAPSHOT_STATE_JSON,
  STAGING_SESSION_ID,
} from './snapshot-store.fixtures'
import {
  restoreFromStateMock,
  CREATED_SNAPSHOT_ID,
  BEFORE_RESTORE_SNAPSHOT_ID,
  TARGET_SNAPSHOT_ID,
  seedSession,
  removeActiveConnection,
  resetSnapshotStoreTestState,
  restoreMocksAndTimers,
} from './test-helpers'

beforeEach(() => {
  resetSnapshotStoreTestState()
})
afterEach(() => {
  restoreMocksAndTimers()
})

describe('restoreSnapshot', () => {
  it('gets state, creates beforeRestore, force-closes in order, then restores IN ORDER', async () => {
    seedSession()
    const order: string[] = []

    ipc.override('get_session_snapshot', () => {
      order.push('get')
      return RESTORE_SNAPSHOT_STATE_JSON
    })
    ipc.override('create_session_snapshot', () => {
      order.push('beforeRestore')
      return BEFORE_RESTORE_SNAPSHOT_ID
    })
    ipc.override('list_session_snapshots', () => [])

    const closeConnectionSpy = vi.fn(async (sessionId: string) => {
      order.push(`close:${sessionId}`)
      removeActiveConnection(sessionId)
      return true
    })
    act(() => {
      useConnectionStore.setState({ closeConnection: closeConnectionSpy })
    })
    restoreFromStateMock.mockImplementation(async () => {
      order.push('restore')
    })

    await act(async () => {
      await useSnapshotStore.getState().restoreSnapshot(TARGET_SNAPSHOT_ID)
    })

    expect(order).toEqual([
      'get',
      'beforeRestore',
      `close:${PROD_SESSION_ID}`,
      `close:${STAGING_SESSION_ID}`,
      'restore',
    ])
    expect(closeConnectionSpy.mock.calls).toEqual([
      [PROD_SESSION_ID, { force: true }],
      [STAGING_SESSION_ID, { force: true }],
    ])
    expect(restoreFromStateMock).toHaveBeenCalledExactlyOnceWith(RESTORE_SNAPSHOT_STATE)
    expect(useSnapshotStore.getState().isBusy).toBe(false)
    expect(useSnapshotStore.getState().isRestoring).toBe(false)
  })

  it('keeps isRestoring true through the whole restore, even after the nested beforeRestore create resets isBusy', async () => {
    seedSession()
    ipc.override('get_session_snapshot', () => RESTORE_SNAPSHOT_STATE_JSON)
    ipc.override('create_session_snapshot', () => BEFORE_RESTORE_SNAPSHOT_ID)
    ipc.override('list_session_snapshots', () => [])

    const closeConnectionSpy = vi.fn(async (sessionId: string) => {
      removeActiveConnection(sessionId)
      return true
    })
    act(() => {
      useConnectionStore.setState({ closeConnection: closeConnectionSpy })
    })

    let busyAtRestore: boolean | null = null
    let restoringAtRestore: boolean | null = null
    restoreFromStateMock.mockImplementation(async () => {
      busyAtRestore = useSnapshotStore.getState().isBusy
      restoringAtRestore = useSnapshotStore.getState().isRestoring
    })

    await act(async () => {
      await useSnapshotStore.getState().restoreSnapshot(TARGET_SNAPSHOT_ID)
    })

    expect(busyAtRestore).toBe(false)
    expect(restoringAtRestore).toBe(true)
    expect(useSnapshotStore.getState().isRestoring).toBe(false)
  })

  it('ignores a second restore call while one is already in progress', async () => {
    seedSession()
    ipc.override('get_session_snapshot', () => RESTORE_SNAPSHOT_STATE_JSON)
    ipc.override('create_session_snapshot', () => BEFORE_RESTORE_SNAPSHOT_ID)
    ipc.override('list_session_snapshots', () => [])

    const closeConnectionSpy = vi.fn(async (sessionId: string) => {
      removeActiveConnection(sessionId)
      return true
    })
    act(() => {
      useConnectionStore.setState({ closeConnection: closeConnectionSpy })
    })

    let releaseRestore: (() => void) | null = null
    const restoreGate = new Promise<void>((resolve) => {
      releaseRestore = resolve
    })
    let secondCallResolved = false
    restoreFromStateMock.mockImplementation(async () => {
      await restoreGate
    })

    let firstCall: Promise<void> = Promise.resolve()
    await act(async () => {
      firstCall = useSnapshotStore.getState().restoreSnapshot(TARGET_SNAPSHOT_ID)
      await Promise.resolve()
    })

    expect(useSnapshotStore.getState().isRestoring).toBe(true)

    await act(async () => {
      await useSnapshotStore.getState().restoreSnapshot(TARGET_SNAPSHOT_ID)
      secondCallResolved = true
    })

    expect(secondCallResolved).toBe(true)
    expect(restoreFromStateMock).toHaveBeenCalledExactlyOnceWith(RESTORE_SNAPSHOT_STATE)

    await act(async () => {
      releaseRestore?.()
      await firstCall
    })

    expect(useSnapshotStore.getState().isRestoring).toBe(false)
  })

  it('skips the beforeRestore snapshot when the current session is empty', async () => {
    ipc.override('get_session_snapshot', () => RESTORE_SNAPSHOT_STATE_JSON)
    act(() => {
      useConnectionStore.setState({
        closeAllConnections: vi.fn(async () => {
          useConnectionStore.setState({
            activeConnections: {},
            activeConnectionOrder: [],
            activeTabId: null,
          })
          return true
        }),
      })
    })

    const createCalls = vi.fn()
    ipc.override('create_session_snapshot', () => {
      createCalls()
      return 1
    })
    const closeConnectionSpy = vi.fn(async () => true)
    act(() => {
      useConnectionStore.setState({ closeConnection: closeConnectionSpy })
    })

    await act(async () => {
      await useSnapshotStore.getState().restoreSnapshot(TARGET_SNAPSHOT_ID)
    })

    expect(createCalls).not.toHaveBeenCalled()
    expect(closeConnectionSpy).not.toHaveBeenCalled()
  })

  it('does not prompt via globalThis.confirm even with dirty connections (force close)', async () => {
    seedSession()
    const confirmSpy = vi.fn(() => true)
    vi.stubGlobal('confirm', confirmSpy)

    ipc.override('get_session_snapshot', () => RESTORE_SNAPSHOT_STATE_JSON)
    ipc.override('create_session_snapshot', () => 1)
    const closeConnectionSpy = vi.fn(async (sessionId: string) => {
      removeActiveConnection(sessionId)
      return true
    })
    act(() => {
      useConnectionStore.setState({ closeConnection: closeConnectionSpy })
    })

    await act(async () => {
      await useSnapshotStore.getState().restoreSnapshot(TARGET_SNAPSHOT_ID)
    })

    expect(closeConnectionSpy.mock.calls).toEqual([
      [PROD_SESSION_ID, { force: true }],
      [STAGING_SESSION_ID, { force: true }],
    ])
    expect(confirmSpy).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('aborts restore when the beforeRestore snapshot cannot be created', async () => {
    seedSession()
    ipc.override('get_session_snapshot', () => RESTORE_SNAPSHOT_STATE_JSON)
    ipc.override('create_session_snapshot', () => {
      throw new Error('disk full')
    })

    const closeConnectionSpy = vi.fn(async () => true)

    act(() => {
      useConnectionStore.setState({ closeConnection: closeConnectionSpy })
    })

    await act(async () => {
      await useSnapshotStore.getState().restoreSnapshot(TARGET_SNAPSHOT_ID)
    })

    expect(closeConnectionSpy).not.toHaveBeenCalled()
    expect(restoreFromStateMock).not.toHaveBeenCalled()
    expect(useConnectionStore.getState().activeConnections[PROD_SESSION_ID]).toBeDefined()
  })

  it('fails fast when a session restore is already in progress', async () => {
    seedSession()
    const createSnapshotSpy = vi.fn(() => 1)
    const getSnapshotSpy = vi.fn(() => RESTORE_SNAPSHOT_STATE_JSON)
    const closeConnectionSpy = vi.fn(async () => true)
    const logFrontendSpy = vi.fn((_args: unknown) => undefined)

    ipc.override('create_session_snapshot', createSnapshotSpy)
    ipc.override('get_session_snapshot', getSnapshotSpy)
    ipc.overridePayload('log_frontend', (args) => {
      logFrontendSpy(args)
      return undefined
    })

    act(() => {
      useSessionRestoreStore.setState({ isRestoring: true })
      useConnectionStore.setState({ closeConnection: closeConnectionSpy })
    })

    await act(async () => {
      await useSnapshotStore.getState().restoreSnapshot(TARGET_SNAPSHOT_ID)
    })

    expect(getSnapshotSpy).not.toHaveBeenCalled()
    expect(createSnapshotSpy).not.toHaveBeenCalled()
    expect(closeConnectionSpy).not.toHaveBeenCalled()
    expect(restoreFromStateMock).not.toHaveBeenCalled()
    expect(logFrontendSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'warn',
        message: '[snapshot] Restore blocked while session restore is already in progress.',
      })
    )
    expect(useToastStore.getState().toasts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          variant: 'error',
          title: 'Restore failed',
          message: 'Session restore is already in progress. Please wait and try again.',
        }),
      ])
    )
    expect(useSnapshotStore.getState().isBusy).toBe(false)
  })

  it('recovers already-closed connections when force-closing fails mid-restore', async () => {
    seedSession()
    ipc.override('get_session_snapshot', () => RESTORE_SNAPSHOT_STATE_JSON)
    ipc.override('create_session_snapshot', () => 1)

    const closeConnectionSpy = vi.fn(async (sessionId: string) => {
      if (sessionId === PROD_SESSION_ID) {
        const state = useConnectionStore.getState()
        const activeConnections = { ...state.activeConnections }
        delete activeConnections[sessionId]
        useConnectionStore.setState({
          activeConnections: activeConnections,
          activeConnectionOrder: state.activeConnectionOrder.filter((id) => id !== sessionId),
          activeTabId: STAGING_SESSION_ID,
        })
        return true
      }

      return false
    })

    restoreFromStateMock.mockImplementation(async (state) => {
      const recoveryState = state as { connections: Array<{ profileId: string }> }
      const existingConnections = useConnectionStore.getState().activeConnections
      useConnectionStore.setState({
        activeConnections: {
          ...existingConnections,
          [RECOVERED_PROD_SESSION_ID]: makeActiveConnection({
            id: RECOVERED_PROD_SESSION_ID,
            profile: makeSavedConnection({ id: PROD_PROFILE_ID, name: 'ProdDB' }),
          }),
        },
        activeConnectionOrder: [RECOVERED_PROD_SESSION_ID, STAGING_SESSION_ID],
        activeTabId: RECOVERED_PROD_SESSION_ID,
      })
      expect(recoveryState.connections).toEqual([
        expect.objectContaining({ profileId: PROD_PROFILE_ID }),
      ])
    })

    act(() => {
      useConnectionStore.setState({ closeConnection: closeConnectionSpy })
    })

    await act(async () => {
      await useSnapshotStore.getState().restoreSnapshot(TARGET_SNAPSHOT_ID)
    })

    expect(closeConnectionSpy.mock.calls).toEqual([
      [PROD_SESSION_ID, { force: true }],
      [STAGING_SESSION_ID, { force: true }],
    ])
    expect(restoreFromStateMock).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        version: 1,
        connections: [expect.objectContaining({ profileId: PROD_PROFILE_ID })],
      })
    )
    expect(useConnectionStore.getState().activeConnections[STAGING_SESSION_ID]).toBeDefined()
    expect(useConnectionStore.getState().activeConnections[RECOVERED_PROD_SESSION_ID]).toBeDefined()
    expect(useConnectionStore.getState().activeConnectionOrder).toEqual([
      RECOVERED_PROD_SESSION_ID,
      STAGING_SESSION_ID,
    ])
  })

  it('fetches the target state before any create/prune (independent of list state)', async () => {
    seedSession()
    const callOrder: string[] = []
    ipc.override('get_session_snapshot', () => {
      callOrder.push('get')
      return RESTORE_SNAPSHOT_STATE_JSON
    })
    ipc.override('create_session_snapshot', () => {
      callOrder.push('create')
      return CREATED_SNAPSHOT_ID
    })
    const closeConnectionSpy = vi.fn(async (sessionId: string) => {
      removeActiveConnection(sessionId)
      return true
    })
    act(() => {
      useConnectionStore.setState({ closeConnection: closeConnectionSpy })
    })

    await act(async () => {
      await useSnapshotStore.getState().restoreSnapshot(TARGET_SNAPSHOT_ID)
    })

    expect(callOrder).toEqual(['get', 'create'])
  })
})
