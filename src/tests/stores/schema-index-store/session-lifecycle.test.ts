import { describe, it, expect, vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { requireDefined } from '../../helpers/assertion-utils'
import { useSchemaIndexStore } from '../../../stores/schema-index-store'
import {
  EMBEDDING_PROGRESS,
  EMPTY_LOADING_PROGRESS,
  FINALIZING_PROGRESS,
  LOADING_SCHEMA_PROGRESS,
  MULTI_SESSION_PROGRESS,
  PROFILE_ONE,
  UNKNOWN_PROFILE_PROGRESS,
} from './store.fixtures'
import {
  GET_INDEX_STATUS_COMMAND,
  registerSchemaIndexSetup,
  SESSION_ONE,
  SESSION_TWO,
} from './test-helpers'

registerSchemaIndexSetup()

describe('useSchemaIndexStore session lifecycle', () => {
  describe('registerSession', () => {
    it('stores session-profile mapping', async () => {
      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)

      const state = useSchemaIndexStore.getState()
      expect(state.sessionToProfile[SESSION_ONE]).toBe(PROFILE_ONE)
      expect(state.profileToSessions[PROFILE_ONE]).toContain(SESSION_ONE)
      expect(state.connections[SESSION_ONE]).toBeDefined()
      expect(state.connections[SESSION_ONE].status).toBe('stale')

      await vi.waitFor(() => {
        expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([{ sessionId: SESSION_ONE }])
      })
    })

    it('stores multiple sessions for the same profile', () => {
      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      useSchemaIndexStore.getState().registerSession(SESSION_TWO, PROFILE_ONE)

      const state = useSchemaIndexStore.getState()
      expect(state.profileToSessions[PROFILE_ONE]).toEqual([SESSION_ONE, SESSION_TWO])
    })

    it('updates status from backend on registration', async () => {
      ipc.override(GET_INDEX_STATUS_COMMAND, () => ({ status: 'ready' }))
      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)

      await vi.waitFor(() => {
        const state = useSchemaIndexStore.getState()
        expect(state.connections[SESSION_ONE].status).toBe('ready')
      })
    })

    it('handles getIndexStatus failure gracefully on registration', async () => {
      ipc.override(GET_INDEX_STATUS_COMMAND, () => {
        throw new Error('Status check failed')
      })
      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)

      await vi.waitFor(() => {
        const logCalls = ipc.payloads<{ level?: string; message?: string }>('log_frontend')
        const hasWarning = logCalls.some(
          (call) =>
            call?.level === 'warn' &&
            String(call?.message ?? '').includes(
              '[schema-index-store] Failed to get initial index status'
            )
        )
        expect(hasWarning).toBe(true)
      })

      const state = useSchemaIndexStore.getState()
      expect(state.connections[SESSION_ONE].status).toBe('stale')
    })
  })

  describe('unregisterSession', () => {
    it('cleans up session mappings', () => {
      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      useSchemaIndexStore.getState().unregisterSession(SESSION_ONE)

      const state = useSchemaIndexStore.getState()
      expect(state.sessionToProfile[SESSION_ONE]).toBeUndefined()
      expect(state.connections[SESSION_ONE]).toBeUndefined()
      expect(state.profileToSessions[PROFILE_ONE]).toBeUndefined()
    })

    it('preserves other sessions for the same profile', () => {
      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      useSchemaIndexStore.getState().registerSession(SESSION_TWO, PROFILE_ONE)
      useSchemaIndexStore.getState().unregisterSession(SESSION_ONE)

      const state = useSchemaIndexStore.getState()
      expect(state.profileToSessions[PROFILE_ONE]).toEqual([SESSION_TWO])
      expect(state.connections[SESSION_TWO]).toBeDefined()
    })
  })

  describe('_handleProgress', () => {
    it('updates status to building with correct counts and phase', () => {
      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      useSchemaIndexStore.getState()._handleProgress(EMBEDDING_PROGRESS)

      const state = useSchemaIndexStore.getState()
      expect(state.connections[SESSION_ONE]).toMatchObject({
        status: 'building',
        phase: EMBEDDING_PROGRESS.phase,
        tablesDone: EMBEDDING_PROGRESS.tablesDone,
        tablesTotal: EMBEDDING_PROGRESS.tablesTotal,
      })
    })

    it('stores loading_schema phase with zero total', () => {
      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      useSchemaIndexStore.getState()._handleProgress(LOADING_SCHEMA_PROGRESS)

      const state = useSchemaIndexStore.getState()
      expect(state.connections[SESSION_ONE]).toMatchObject({
        phase: LOADING_SCHEMA_PROGRESS.phase,
        tablesDone: LOADING_SCHEMA_PROGRESS.tablesDone,
        tablesTotal: LOADING_SCHEMA_PROGRESS.tablesTotal,
      })
    })

    it('stores finalizing phase after table indexing reaches completion', () => {
      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      useSchemaIndexStore.getState()._handleProgress(FINALIZING_PROGRESS)

      const state = useSchemaIndexStore.getState()
      expect(state.connections[SESSION_ONE]).toMatchObject({
        phase: FINALIZING_PROGRESS.phase,
        tablesDone: FINALIZING_PROGRESS.tablesDone,
        tablesTotal: FINALIZING_PROGRESS.tablesTotal,
      })
    })

    it('updates all sessions for the profile', () => {
      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      useSchemaIndexStore.getState().registerSession(SESSION_TWO, PROFILE_ONE)
      useSchemaIndexStore.getState()._handleProgress(MULTI_SESSION_PROGRESS)

      const state = useSchemaIndexStore.getState()
      const expected = {
        status: 'building',
        phase: MULTI_SESSION_PROGRESS.phase,
        tablesDone: MULTI_SESSION_PROGRESS.tablesDone,
        tablesTotal: MULTI_SESSION_PROGRESS.tablesTotal,
      }
      expect(state.connections[SESSION_ONE]).toMatchObject(expected)
      expect(state.connections[SESSION_TWO]).toMatchObject(expected)
    })
  })

  describe('_handleComplete', () => {
    it('updates status to ready with timestamp and clears phase', () => {
      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      useSchemaIndexStore.getState()._handleProgress(EMBEDDING_PROGRESS)
      const beforeTime = Date.now()
      useSchemaIndexStore.getState()._handleComplete(PROFILE_ONE)

      const state = useSchemaIndexStore.getState()
      expect(state.connections[SESSION_ONE].status).toBe('ready')
      expect(state.connections[SESSION_ONE].phase).toBeNull()
      expect(state.connections[SESSION_ONE].lastBuildTimestamp).toBeGreaterThanOrEqual(beforeTime)
    })
  })

  describe('_handleError', () => {
    it('updates status to error with message and clears phase', () => {
      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      useSchemaIndexStore.getState()._handleProgress(EMPTY_LOADING_PROGRESS)
      useSchemaIndexStore.getState()._handleError(PROFILE_ONE, 'Something went wrong')

      const state = useSchemaIndexStore.getState()
      expect(state.connections[SESSION_ONE].status).toBe('error')
      expect(state.connections[SESSION_ONE].phase).toBeNull()
      expect(state.connections[SESSION_ONE].error).toBe('Something went wrong')
    })
  })

  describe('getStatusForSession', () => {
    it('returns connection index state for registered session', () => {
      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)

      const status = requireDefined(
        useSchemaIndexStore.getState().getStatusForSession(SESSION_ONE),
        'index status'
      )
      expect(status.status).toBe('stale')
    })
  })

  describe('_handleProgress / _handleComplete / _handleError with no sessions', () => {
    it('_handleProgress does nothing for unknown profile', () => {
      useSchemaIndexStore.getState()._handleProgress(UNKNOWN_PROFILE_PROGRESS)
      expect(useSchemaIndexStore.getState().connections).toEqual({})
    })
  })
})
