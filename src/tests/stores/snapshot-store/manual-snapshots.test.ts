import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act } from '@testing-library/react'
import { ipc } from '../../ipc-mock'
import {
  registerSnapshotScheduler,
  SNAPSHOT_CHECK_INTERVAL_MS,
  useSnapshotStore,
} from '../../../stores/snapshot-store'
import { useSessionRestoreStore } from '../../../stores/session-restore-store'
import * as tauriEnv from '../../../lib/tauri-env'
import {
  EXPECTED_MANUAL_SNAPSHOT_METADATA,
  EXPECTED_MANUAL_SNAPSHOT_SUMMARY,
  MANUAL_SNAPSHOT_LIST,
} from './snapshot-store.fixtures'
import {
  CUSTOM_KEEP_SETTING,
  CREATED_SNAPSHOT_ID,
  SELECTED_SNAPSHOT_ID,
  OTHER_SELECTED_SNAPSHOT_ID,
  TWO_SCHEDULER_INTERVALS,
  seedSnapshotSettings,
  seedSession,
  resetSnapshotStoreTestState,
  restoreMocksAndTimers,
} from './test-helpers'

beforeEach(() => {
  resetSnapshotStoreTestState()
})
afterEach(() => {
  restoreMocksAndTimers()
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
