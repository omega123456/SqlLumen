import { beforeEach, describe, expect, it } from 'vitest'
import { ipc, expectToast } from '../../ipc-mock'
import { useProcessListStore } from '../../../stores/processlist-store'
import { useHistoryStore } from '../../../stores/history-store'
import { useToastStore } from '../../../stores/toast-store'
import {
  ACTIVE_AND_IDLE_ROWS,
  FIRST_TWO_IDS,
  MIXED_KILL_RESULTS,
  PRESELECTED_STALE_IDS,
} from './processlist-store.fixtures'
import {
  CONN,
  SESSION,
  GET_PROCESSLIST_COMMAND,
  SAMPLE_ROW_COUNT,
  makeRows,
  resetStore,
} from './test-helpers'

beforeEach(() => {
  resetStore()
})

describe('processlist-store', () => {
  describe('fetchProcessList', () => {
    it('fetches rows and updates state', async () => {
      const rows = makeRows(SAMPLE_ROW_COUNT)
      ipc.override(GET_PROCESSLIST_COMMAND, () => rows)

      await useProcessListStore.getState().fetchProcessList(CONN, SESSION, true)

      const state = useProcessListStore.getState()
      expect(state.rowsByConnection[CONN]).toEqual(rows)
      expect(state.isFetchingByConnection[CONN]).toBe(false)
      expect(state.lastRefreshedAtByConnection[CONN]).toBeGreaterThan(0)
      expect(state.fetchErrorByConnection[CONN]).toBeNull()
    })

    it('reconciles selected IDs with new rows', async () => {
      useProcessListStore.setState({
        selectedIdsByConnection: { [CONN]: new Set(PRESELECTED_STALE_IDS) },
      })

      const rows = makeRows(SAMPLE_ROW_COUNT)
      ipc.override(GET_PROCESSLIST_COMMAND, () => rows)

      await useProcessListStore.getState().fetchProcessList(CONN, SESSION, true)

      const selected = useProcessListStore.getState().selectedIdsByConnection[CONN]
      expect(selected).toEqual(new Set(FIRST_TWO_IDS))
    })

    it('removes selected IDs for rows hidden by the exclude-idle filter after refresh', async () => {
      useProcessListStore.setState({
        selectedIdsByConnection: { [CONN]: new Set(FIRST_TWO_IDS) },
        excludeIdleConnectionsByConnection: { [CONN]: true },
      })

      ipc.override(GET_PROCESSLIST_COMMAND, () => ACTIVE_AND_IDLE_ROWS)

      await useProcessListStore.getState().fetchProcessList(CONN, SESSION, true)

      expect(useProcessListStore.getState().selectedIdsByConnection[CONN]).toEqual(new Set([1]))
    })

    it('preserves all selected IDs when exclude-idle filter is off', async () => {
      useProcessListStore.setState({
        selectedIdsByConnection: { [CONN]: new Set(FIRST_TWO_IDS) },
        excludeIdleConnectionsByConnection: { [CONN]: false },
      })

      ipc.override(GET_PROCESSLIST_COMMAND, () => ACTIVE_AND_IDLE_ROWS)

      await useProcessListStore.getState().fetchProcessList(CONN, SESSION, true)

      expect(useProcessListStore.getState().selectedIdsByConnection[CONN]).toEqual(
        new Set(FIRST_TWO_IDS)
      )
    })

    it('shows error toast on manual fetch failure', async () => {
      ipc.override(GET_PROCESSLIST_COMMAND, () => {
        throw new Error('fail')
      })

      await useProcessListStore.getState().fetchProcessList(CONN, SESSION, true)

      await expectToast('error', 'Failed to fetch process list')
      expect(useProcessListStore.getState().fetchErrorByConnection[CONN]).toBe('fail')
    })

    it('logs warning on auto-refresh failure and throttles toasts', async () => {
      ipc.override(GET_PROCESSLIST_COMMAND, () => {
        throw new Error('timeout')
      })

      await useProcessListStore.getState().fetchProcessList(CONN, SESSION, false)

      const logCalls = ipc.payloads<{ level?: string; message?: string }>('log_frontend')
      const hasAutoRefreshWarning = logCalls.some(
        (call) =>
          call?.level === 'warn' && String(call?.message ?? '').includes('Auto-refresh failed')
      )
      expect(hasAutoRefreshWarning).toBe(true)
      await expectToast('error', 'Process list refresh failed')

      const toastsBefore = [...useToastStore.getState().toasts]
      ipc.override(GET_PROCESSLIST_COMMAND, () => {
        throw new Error('timeout')
      })
      await useProcessListStore.getState().fetchProcessList(CONN, SESSION, false)
      expect(useToastStore.getState().toasts).toEqual(toastsBefore)
    })

    it('normalizes non-Error throw values on manual fetch failure', async () => {
      ipc.override(GET_PROCESSLIST_COMMAND, () => {
        throw 'plain-error'
      })

      await useProcessListStore.getState().fetchProcessList(CONN, SESSION, true)

      await expectToast('error', 'Failed to fetch process list')
      expect(useProcessListStore.getState().fetchErrorByConnection[CONN]).toBe('plain-error')
    })

    it('skips overlapping fetches', async () => {
      let callCount = 0
      ipc.override(GET_PROCESSLIST_COMMAND, () => {
        callCount++
        return makeRows(1)
      })

      useProcessListStore.setState({
        isFetchingByConnection: { [CONN]: true },
      })

      await useProcessListStore.getState().fetchProcessList(CONN, SESSION, true)
      expect(callCount).toBe(0)
    })
  })

  describe('killSelectedProcesses', () => {
    it('calls kill with selected IDs', async () => {
      ipc.overridePayload<{ ids: number[] }>('kill_queries', (args) => {
        expect(args?.ids).toEqual(FIRST_TWO_IDS)
        return MIXED_KILL_RESULTS
      })

      useProcessListStore.setState({
        selectedIdsByConnection: { [CONN]: new Set(FIRST_TWO_IDS) },
      })

      const killResult = await useProcessListStore.getState().killSelectedProcesses(CONN, SESSION)
      expect(killResult).toEqual(MIXED_KILL_RESULTS)
    })

    it('returns empty array when no selection', async () => {
      const killResult = await useProcessListStore.getState().killSelectedProcesses(CONN, SESSION)
      expect(killResult).toEqual([])
    })

    it('refreshes loaded query history after killing', async () => {
      ipc.override('kill_queries', () => [{ id: 1, success: true, error: null }])
      useProcessListStore.setState({
        selectedIdsByConnection: { [CONN]: new Set([1]) },
      })
      useHistoryStore.setState({
        entriesByConnection: { [CONN]: [] },
      })

      await useProcessListStore.getState().killSelectedProcesses(CONN, SESSION)

      expect(ipc.payloads('list_history')).toEqual([
        expect.objectContaining({ connectionId: CONN, page: 1 }),
      ])
    })
  })
})
