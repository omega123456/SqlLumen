import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act } from '@testing-library/react'
import { getUnixTime, subDays, subHours } from 'date-fns'

import { ipc } from '../ipc-mock'
import {
  makeActiveConnection,
  makeSavedConnection,
  resetConnectionStore,
} from '../helpers/connection-test-utils'
import { resetSettingsStore } from '../helpers/settings-test-utils'
import {
  _resetSnapshotSchedulerForTests,
  registerSnapshotScheduler,
  SNAPSHOT_CHECK_INTERVAL_MS,
  useSnapshotStore,
} from '../../stores/snapshot-store'
import { useConnectionStore } from '../../stores/connection-store'
import { useWorkspaceStore } from '../../stores/workspace-store'
import { useSessionRestoreStore } from '../../stores/session-restore-store'
import { useToastStore } from '../../stores/toast-store'
import { resetWorkspaceStore } from '../helpers/workspace-test-utils'
import * as tauriEnv from '../../lib/tauri-env'
import type { WorkspaceTab } from '../../types/schema'
import { TEST_DATABASE } from '../helpers/test-constants'
import {
  EXPECTED_MANUAL_SNAPSHOT_METADATA,
  EXPECTED_MANUAL_SNAPSHOT_SUMMARY,
  LOCAL_CALENDAR_SCENARIOS,
  MANUAL_SNAPSHOT_LIST,
  PROD_PROFILE_ID,
  PROD_SESSION_ID,
  RECOVERED_PROD_SESSION_ID,
  RESTORE_SNAPSHOT_STATE,
  RESTORE_SNAPSHOT_STATE_JSON,
  STAGING_PROFILE_ID,
  STAGING_SESSION_ID,
  type PeriodicBoundaryScenario,
} from './snapshot-store.fixtures'

const restoreFromStateMock = vi.fn(async (_state: unknown) => {})

const SNAPSHOT_FREQUENCY_KEY = 'snapshots.frequency'
const SNAPSHOT_KEEP_KEY = 'snapshots.keep'
const SNAPSHOT_LAST_PERIODIC_AT_KEY = 'snapshots.lastPeriodicAt'
const DEFAULT_KEEP_SETTING = '10'
const CUSTOM_KEEP_SETTING = String(EXPECTED_MANUAL_SNAPSHOT_METADATA.keep)
const CREATED_SNAPSHOT_ID = 7
const BEFORE_RESTORE_SNAPSHOT_ID = 99
const TARGET_SNAPSHOT_ID = 5
const SELECTED_SNAPSHOT_ID = 3
const OTHER_SELECTED_SNAPSHOT_ID = 9
const TWO_SCHEDULER_INTERVALS = 2
const YESTERDAY_OFFSET_HOURS = 25
const LAST_WEEK_OFFSET_DAYS = 8
const DAILY_CHECK_TIMESTAMP = '2026-06-06T14:15:16Z'
const WEEKLY_CHECK_TIMESTAMP = '2026-06-10T09:30:45Z'
const SERVER_VERSION = '8.0.0'

function seedSnapshotSettings(frequency = 'daily', keep = DEFAULT_KEEP_SETTING): void {
  resetSettingsStore({ [SNAPSHOT_FREQUENCY_KEY]: frequency, [SNAPSHOT_KEEP_KEY]: keep })
}

function queryTab(connectionId: string, id: string): WorkspaceTab {
  return { id: id, type: 'query-editor', label: 'Query', connectionId: connectionId }
}

function seedSession(): void {
  const prod = makeSavedConnection({
    id: PROD_PROFILE_ID,
    name: 'ProdDB',
    defaultDatabase: TEST_DATABASE,
    color: null,
  })
  const staging = makeSavedConnection({
    id: STAGING_PROFILE_ID,
    name: 'Staging',
    defaultDatabase: TEST_DATABASE,
    color: null,
  })
  useConnectionStore.setState({
    activeConnections: {
      [PROD_SESSION_ID]: makeActiveConnection({
        id: PROD_SESSION_ID,
        profile: prod,
        serverVersion: SERVER_VERSION,
      }),
      [STAGING_SESSION_ID]: makeActiveConnection({
        id: STAGING_SESSION_ID,
        profile: staging,
        serverVersion: SERVER_VERSION,
      }),
    },
    activeConnectionOrder: [PROD_SESSION_ID, STAGING_SESSION_ID],
    activeTabId: PROD_SESSION_ID,
  })
  useWorkspaceStore.setState({
    tabsByConnection: {
      [PROD_SESSION_ID]: [
        queryTab(PROD_SESSION_ID, 't1'),
        queryTab(PROD_SESSION_ID, 't2'),
        {
          id: 't3',
          type: 'processlist',
          label: 'Processes',
          connectionId: PROD_SESSION_ID,
        },
      ],
      [STAGING_SESSION_ID]: [queryTab(STAGING_SESSION_ID, 't4')],
    },
  })
}

function removeActiveConnection(sessionId: string): void {
  const state = useConnectionStore.getState()
  const activeConnections = { ...state.activeConnections }
  delete activeConnections[sessionId]
  useConnectionStore.setState({
    activeConnections: activeConnections,
    activeConnectionOrder: state.activeConnectionOrder.filter((id) => id !== sessionId),
    activeTabId: state.activeTabId === sessionId ? null : state.activeTabId,
  })
}

beforeEach(() => {
  restoreFromStateMock.mockReset()
  restoreFromStateMock.mockResolvedValue(undefined)
  useSessionRestoreStore.setState({
    ...useSessionRestoreStore.getInitialState(),
    restoreFromState: restoreFromStateMock,
  })
  useSnapshotStore.setState(useSnapshotStore.getInitialState(), true)
  resetConnectionStore()
  resetWorkspaceStore()
  seedSnapshotSettings('daily', DEFAULT_KEEP_SETTING)
  useToastStore.setState({ toasts: [] })

  ipc.override('log_frontend', () => undefined)
  _resetSnapshotSchedulerForTests()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('createManualSnapshot', () => {
  it('computes counts/summary, passes current keep, and reloads the list', async () => {
    seedSession()
    seedSnapshotSettings('daily', CUSTOM_KEEP_SETTING)

    let createArgs: { summaryJson: string; [key: string]: unknown } | undefined
    ipc.overridePayload<{ summaryJson: string; [key: string]: unknown }>(
      'create_session_snapshot',
      (args) => {
        createArgs = args
        return 1
      }
    )
    ipc.override('list_session_snapshots', () => MANUAL_SNAPSHOT_LIST)

    await act(async () => {
      await useSnapshotStore.getState().createManualSnapshot()
    })

    expect(createArgs).toMatchObject(EXPECTED_MANUAL_SNAPSHOT_METADATA)
    const summary = JSON.parse(createArgs?.summaryJson ?? '')
    expect(summary).toEqual(EXPECTED_MANUAL_SNAPSHOT_SUMMARY)
    expect(useSnapshotStore.getState().snapshots).toEqual(MANUAL_SNAPSHOT_LIST)
    expect(useSnapshotStore.getState().isBusy).toBe(false)
  })
})

describe('automatic snapshot persistence guard', () => {
  it('suppresses automatic snapshots but permits explicit snapshots', async () => {
    useSessionRestoreStore.setState({ hasIncompleteRestore: true })
    ipc.override('create_session_snapshot', () => CREATED_SNAPSHOT_ID)
    ipc.override('list_session_snapshots', () => [])

    await expect(useSnapshotStore.getState().createAutoSnapshot('daily')).resolves.toBeNull()
    await expect(useSnapshotStore.getState().createAutoSnapshot('weekly')).resolves.toBeNull()
    await expect(useSnapshotStore.getState().createAutoSnapshot('onClose')).resolves.toBeNull()
    expect(ipc.payloads('create_session_snapshot')).toEqual([])

    await expect(useSnapshotStore.getState().createAutoSnapshot('beforeRestore')).resolves.toBe(
      CREATED_SNAPSHOT_ID
    )
    await useSnapshotStore.getState().createManualSnapshot()
    expect(
      ipc
        .payloads<{ triggerType: string }>('create_session_snapshot')
        .map((args) => args.triggerType)
    ).toEqual(['beforeRestore', 'manual'])
  })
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

describe('registerSnapshotScheduler', () => {
  it('does not register the periodic loop outside Tauri', () => {
    vi.useFakeTimers()
    vi.spyOn(tauriEnv, 'hasTauriApis').mockReturnValue(false)
    const runPeriodicCheckSpy = vi.fn(async () => undefined)

    act(() => {
      useSnapshotStore.setState({ runPeriodicCheck: runPeriodicCheckSpy })
    })

    registerSnapshotScheduler()
    vi.advanceTimersByTime(SNAPSHOT_CHECK_INTERVAL_MS * TWO_SCHEDULER_INTERVALS)

    expect(runPeriodicCheckSpy).not.toHaveBeenCalled()
  })
})

describe('deleteSnapshot', () => {
  it('reloads the list and clears selection when the deleted snapshot was selected', async () => {
    act(() => {
      useSnapshotStore.setState({ selectedSnapshotId: SELECTED_SNAPSHOT_ID })
    })
    let deleted: number | undefined
    ipc.overrideArgs<{ id: number }>('delete_session_snapshot', (args) => {
      deleted = args.id
      return undefined
    })
    ipc.override('list_session_snapshots', () => [])

    await act(async () => {
      await useSnapshotStore.getState().deleteSnapshot(SELECTED_SNAPSHOT_ID)
    })

    expect(deleted).toBe(SELECTED_SNAPSHOT_ID)
    expect(useSnapshotStore.getState().selectedSnapshotId).toBeNull()
  })

  it('keeps selection when a different snapshot is deleted', async () => {
    act(() => {
      useSnapshotStore.setState({ selectedSnapshotId: OTHER_SELECTED_SNAPSHOT_ID })
    })
    ipc.override('delete_session_snapshot', () => undefined)
    ipc.override('list_session_snapshots', () => [])

    await act(async () => {
      await useSnapshotStore.getState().deleteSnapshot(SELECTED_SNAPSHOT_ID)
    })

    expect(useSnapshotStore.getState().selectedSnapshotId).toBe(OTHER_SELECTED_SNAPSHOT_ID)
  })
})

describe('runPeriodicCheck — daily', () => {
  it('creates a daily snapshot only when crossing a day boundary and updates the marker', async () => {
    seedSession()
    vi.useFakeTimers()
    const now = new Date(DAILY_CHECK_TIMESTAMP)
    vi.setSystemTime(now)
    seedSnapshotSettings('daily', DEFAULT_KEEP_SETTING)

    const yesterdayEpochSeconds = String(getUnixTime(subHours(now, YESTERDAY_OFFSET_HOURS)))
    let setMarker: string | undefined
    ipc.override('get_setting', () => yesterdayEpochSeconds)
    ipc.overridePayload<{ key: string; value: string }>('set_setting', (payload) => {
      if (payload.key === SNAPSHOT_LAST_PERIODIC_AT_KEY) {
        setMarker = payload.value
      }
      return undefined
    })
    const createCalls = vi.fn()
    ipc.overridePayload<{ triggerType: string }>('create_session_snapshot', (args) => {
      createCalls(args.triggerType)
      return 1
    })

    await act(async () => {
      await useSnapshotStore.getState().runPeriodicCheck()
    })

    expect(createCalls).toHaveBeenCalledExactlyOnceWith('daily')
    expect(setMarker).toBe(String(getUnixTime(now)))
  })

  it('does NOT create a daily snapshot when the marker is within today', async () => {
    seedSession()
    vi.useFakeTimers()
    const now = new Date(DAILY_CHECK_TIMESTAMP)
    vi.setSystemTime(now)
    ipc.override('get_setting', () => String(getUnixTime(now)))
    ipc.override('set_setting', () => undefined)
    const createCalls = vi.fn()
    ipc.override('create_session_snapshot', () => {
      createCalls()
      return 1
    })

    await act(async () => {
      await useSnapshotStore.getState().runPeriodicCheck()
    })

    expect(createCalls).not.toHaveBeenCalled()
  })
})

describe('runPeriodicCheck — weekly', () => {
  it('creates a weekly snapshot only when crossing a week boundary and updates the marker', async () => {
    seedSession()
    vi.useFakeTimers()
    const now = new Date(WEEKLY_CHECK_TIMESTAMP)
    vi.setSystemTime(now)
    seedSnapshotSettings('weekly', DEFAULT_KEEP_SETTING)

    const lastWeekEpochSeconds = String(getUnixTime(subDays(now, LAST_WEEK_OFFSET_DAYS)))
    let setMarker: string | undefined
    ipc.override('get_setting', () => lastWeekEpochSeconds)
    ipc.overridePayload<{ key: string; value: string }>('set_setting', (payload) => {
      if (payload.key === SNAPSHOT_LAST_PERIODIC_AT_KEY) {
        setMarker = payload.value
      }
      return undefined
    })
    const createCalls = vi.fn()
    ipc.overridePayload<{ triggerType: string }>('create_session_snapshot', (args) => {
      createCalls(args.triggerType)
      return 1
    })

    await act(async () => {
      await useSnapshotStore.getState().runPeriodicCheck()
    })

    expect(createCalls).toHaveBeenCalledExactlyOnceWith('weekly')
    expect(setMarker).toBe(String(getUnixTime(now)))
  })

  it('does NOT create a weekly snapshot when the marker is within the current week', async () => {
    seedSession()
    vi.useFakeTimers()
    const now = new Date(WEEKLY_CHECK_TIMESTAMP)
    vi.setSystemTime(now)
    seedSnapshotSettings('weekly', DEFAULT_KEEP_SETTING)
    ipc.override('get_setting', () => String(getUnixTime(now)))
    ipc.override('set_setting', () => undefined)
    const createCalls = vi.fn()
    ipc.override('create_session_snapshot', () => {
      createCalls()
      return 1
    })

    await act(async () => {
      await useSnapshotStore.getState().runPeriodicCheck()
    })

    expect(createCalls).not.toHaveBeenCalled()
  })
})

describe('off frequency', () => {
  beforeEach(() => {
    seedSnapshotSettings('off', DEFAULT_KEEP_SETTING)
  })

  it('suppresses periodic snapshots', async () => {
    seedSession()
    const createCalls = vi.fn()
    ipc.override('get_setting', () => null)
    ipc.override('set_setting', () => undefined)
    ipc.override('create_session_snapshot', () => {
      createCalls()
      return 1
    })

    await act(async () => {
      await useSnapshotStore.getState().runPeriodicCheck()
    })

    expect(createCalls).not.toHaveBeenCalled()
  })

  it('suppresses on-close snapshots', async () => {
    seedSession()
    const createCalls = vi.fn()
    ipc.override('create_session_snapshot', () => {
      createCalls()
      return 1
    })

    await act(async () => {
      await useSnapshotStore.getState().handleAppClose()
    })

    expect(createCalls).not.toHaveBeenCalled()
  })
})

describe('handleAppClose', () => {
  it('creates an onClose snapshot when frequency is not off', async () => {
    seedSession()
    const createCalls = vi.fn()
    ipc.overridePayload<{ triggerType: string }>('create_session_snapshot', (args) => {
      createCalls(args.triggerType)
      return 1
    })

    await act(async () => {
      await useSnapshotStore.getState().handleAppClose()
    })

    expect(createCalls).toHaveBeenCalledExactlyOnceWith('onClose')
  })
})

describe('runPeriodicCheck — local calendar boundaries', () => {
  async function periodicSnapshotCreated(scenario: PeriodicBoundaryScenario): Promise<boolean> {
    seedSession()
    vi.useFakeTimers()
    vi.setSystemTime(scenario.now)
    seedSnapshotSettings(scenario.frequency, DEFAULT_KEEP_SETTING)
    const markerEpochSeconds = String(getUnixTime(scenario.marker))
    ipc.override('get_setting', () => markerEpochSeconds)
    ipc.override('set_setting', () => undefined)
    const createCalls = vi.fn()
    ipc.override('create_session_snapshot', () => {
      createCalls()
      return 1
    })

    await act(async () => {
      await useSnapshotStore.getState().runPeriodicCheck()
    })

    return createCalls.mock.calls.length > 0
  }

  it('starts a new daily period at local midnight', async () => {
    const created = await periodicSnapshotCreated(LOCAL_CALENDAR_SCENARIOS.dailyCrossesMidnight)

    expect(created).toBe(true)
  })

  it('stays in the same daily period across a whole local day', async () => {
    const created = await periodicSnapshotCreated(LOCAL_CALENDAR_SCENARIOS.dailySameDay)

    expect(created).toBe(false)
  })

  it('starts a new weekly period on local Monday', async () => {
    const created = await periodicSnapshotCreated(LOCAL_CALENDAR_SCENARIOS.weeklyCrossesMonday)

    expect(created).toBe(true)
  })

  it('keeps Monday to Sunday in one weekly period', async () => {
    const created = await periodicSnapshotCreated(LOCAL_CALENDAR_SCENARIOS.weeklyMondayToSunday)

    expect(created).toBe(false)
  })
})
