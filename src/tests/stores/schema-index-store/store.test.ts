import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { ipc } from '../../ipc-mock'
import { requireDefined } from '../../helpers/assertion-utils'
import { silenceConsole } from '../../helpers/console-test-utils'
import { settingsWith } from '../../helpers/settings-test-utils'
import {
  useSchemaIndexStore,
  _resetSchemaIndexStoreForTest,
} from '../../../stores/schema-index-store'
import { useSettingsStore } from '../../../stores/settings-store'
import {
  EMBEDDING_PROGRESS,
  EMPTY_LOADING_PROGRESS,
  FINALIZING_PROGRESS,
  LOADING_SCHEMA_PROGRESS,
  MULTI_SESSION_PROGRESS,
  PROFILE_ONE,
  PROFILE_TWO,
  UNKNOWN_PROFILE_PROGRESS,
} from './store.fixtures'

const SESSION_ONE = 'session-1'
const SESSION_TWO = 'session-2'
const GET_INDEX_STATUS_COMMAND = 'get_index_status'
const BUILD_SCHEMA_INDEX_COMMAND = 'build_schema_index'
const FORCE_REBUILD_COMMAND = 'force_rebuild_schema_index'
const INVALIDATE_SCHEMA_INDEX_COMMAND = 'invalidate_schema_index'
const EMBEDDING_MODEL_SETTING_KEY = 'ai.embeddingModel'
const NO_OP_SETTLE_WAIT_MS = 20
const REBUILD_FAILURE_SETTLE_WAIT_MS = 50

beforeEach(() => {
  useSchemaIndexStore.setState(useSchemaIndexStore.getInitialState(), true)
  ipc.override(GET_INDEX_STATUS_COMMAND, () => ({ status: 'stale' }))
  ipc.override(BUILD_SCHEMA_INDEX_COMMAND, () => undefined)
  ipc.override(FORCE_REBUILD_COMMAND, () => undefined)
  ipc.override(INVALIDATE_SCHEMA_INDEX_COMMAND, () => undefined)
})

afterEach(() => {
  _resetSchemaIndexStoreForTest()
})

describe('useSchemaIndexStore', () => {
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

  describe('triggerBuild', () => {
    it('calls buildSchemaIndex and checks status after', async () => {
      ipc.override(GET_INDEX_STATUS_COMMAND, () => ({ status: 'building' }))
      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      await vi.waitFor(() => {
        expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([{ sessionId: SESSION_ONE }])
      })
      ipc.override(GET_INDEX_STATUS_COMMAND, () => ({ status: 'building' }))

      await useSchemaIndexStore.getState().triggerBuild(SESSION_ONE)

      expect(ipc.calls(BUILD_SCHEMA_INDEX_COMMAND)).toEqual([{ sessionId: SESSION_ONE }])
      expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([
        { sessionId: SESSION_ONE },
        { sessionId: SESSION_ONE },
      ])
    })

    it('sets error status when build fails', async () => {
      silenceConsole('error')
      ipc.override(BUILD_SCHEMA_INDEX_COMMAND, () => {
        throw new Error('Build failed')
      })

      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      await vi.waitFor(() => {
        expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([{ sessionId: SESSION_ONE }])
      })

      await useSchemaIndexStore.getState().triggerBuild(SESSION_ONE)

      const state = useSchemaIndexStore.getState()
      expect(state.connections[SESSION_ONE].status).toBe('error')
      expect(state.connections[SESSION_ONE].error).toBe('Build failed')
    })

    it('updates status to not_configured when backend returns not_configured', async () => {
      ipc.override(GET_INDEX_STATUS_COMMAND, () => ({ status: 'not_configured' }))

      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      await vi.waitFor(() => {
        expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([{ sessionId: SESSION_ONE }])
      })

      await useSchemaIndexStore.getState().triggerBuild(SESSION_ONE)

      const state = useSchemaIndexStore.getState()
      expect(state.connections[SESSION_ONE].status).toBe('not_configured')
    })

    it('should NOT call buildSchemaIndex for a second session when the same profile already has a completed build', async () => {
      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      await vi.waitFor(() => {
        expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([{ sessionId: SESSION_ONE }])
      })
      await useSchemaIndexStore.getState().triggerBuild(SESSION_ONE)
      useSchemaIndexStore.getState()._handleComplete(PROFILE_ONE)

      const buildCallsBefore = [...ipc.calls(BUILD_SCHEMA_INDEX_COMMAND)]

      useSchemaIndexStore.getState().registerSession(SESSION_TWO, PROFILE_ONE)
      await vi.waitFor(() => {
        expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toContainEqual({ sessionId: SESSION_TWO })
      })
      await useSchemaIndexStore.getState().triggerBuild(SESSION_TWO)
      expect(ipc.calls(BUILD_SCHEMA_INDEX_COMMAND)).toEqual(buildCallsBefore)
    })

    it('should NOT call buildSchemaIndex for concurrent sessions to the same profile', async () => {
      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      useSchemaIndexStore.getState().registerSession(SESSION_TWO, PROFILE_ONE)
      await vi.waitFor(() => {
        expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([
          { sessionId: SESSION_ONE },
          { sessionId: SESSION_TWO },
        ])
      })

      const p1 = useSchemaIndexStore.getState().triggerBuild(SESSION_ONE)
      const p2 = useSchemaIndexStore.getState().triggerBuild(SESSION_TWO)
      await Promise.all([p1, p2])
      expect(ipc.calls(BUILD_SCHEMA_INDEX_COMMAND)).toEqual([{ sessionId: SESSION_ONE }])
    })
  })

  describe('triggerInvalidation', () => {
    it('calls invalidateSchemaIndex with correct args', async () => {
      await useSchemaIndexStore.getState().triggerInvalidation(SESSION_ONE, ['db.users'])
      const lastCall = ipc.lastPayload<{ sessionId: string; tables: string[] }>(
        INVALIDATE_SCHEMA_INDEX_COMMAND
      )
      expect(lastCall?.sessionId).toBe(SESSION_ONE)
      expect(lastCall?.tables).toEqual(['db.users'])
    })

    it('handles invalidation failure gracefully', async () => {
      const consoleSpy = silenceConsole('error')
      ipc.override(INVALIDATE_SCHEMA_INDEX_COMMAND, () => {
        throw new Error('Invalidation failed')
      })

      await useSchemaIndexStore.getState().triggerInvalidation(SESSION_ONE, ['db.users'])
      expect(consoleSpy).not.toHaveBeenCalled()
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

  describe('settings subscription', () => {
    it('does not trigger rebuild when embedding model has not changed', async () => {
      useSettingsStore.setState({ settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: '' }) })

      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      await vi.waitFor(() => {
        expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([{ sessionId: SESSION_ONE }])
      })

      useSettingsStore.setState({ settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: '' }) })

      await new Promise((resolve) => setTimeout(resolve, NO_OP_SETTLE_WAIT_MS))

      expect(ipc.calls(BUILD_SCHEMA_INDEX_COMMAND)).toEqual([])
    })

    it('triggers rebuild for all sessions when embedding model changes', async () => {
      useSettingsStore.setState({ settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: '' }) })

      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      useSchemaIndexStore.getState().registerSession(SESSION_TWO, PROFILE_TWO)

      await vi.waitFor(() => {
        expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([
          { sessionId: SESSION_ONE },
          { sessionId: SESSION_TWO },
        ])
      })

      silenceConsole('error')

      useSettingsStore.setState({
        settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: 'new-model' }),
      })

      await vi.waitFor(() => {
        expect(ipc.calls(BUILD_SCHEMA_INDEX_COMMAND)).toEqual([
          { sessionId: SESSION_ONE },
          { sessionId: SESSION_TWO },
        ])
      })
    })

    it('cleans up subscription on last unregister and re-establishes on next register', async () => {
      useSettingsStore.setState({ settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: '' }) })

      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      await vi.waitFor(() => {
        expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([{ sessionId: SESSION_ONE }])
      })
      useSchemaIndexStore.getState().unregisterSession(SESSION_ONE)

      useSettingsStore.setState({
        settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: 'model-a' }),
      })
      await new Promise((resolve) => setTimeout(resolve, NO_OP_SETTLE_WAIT_MS))
      expect(ipc.calls(BUILD_SCHEMA_INDEX_COMMAND)).toEqual([])

      useSchemaIndexStore.getState().registerSession(SESSION_TWO, PROFILE_TWO)
      await vi.waitFor(() => {
        expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([
          { sessionId: SESSION_ONE },
          { sessionId: SESSION_TWO },
        ])
      })

      silenceConsole('error')

      useSettingsStore.setState({
        settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: 'model-b' }),
      })
      await vi.waitFor(() => {
        expect(ipc.calls(BUILD_SCHEMA_INDEX_COMMAND)).toEqual([{ sessionId: SESSION_TWO }])
      })
    })

    it('keeps subscription active when sessions remain after partial unregister', async () => {
      useSettingsStore.setState({ settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: '' }) })

      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      useSchemaIndexStore.getState().registerSession(SESSION_TWO, PROFILE_TWO)
      await vi.waitFor(() => {
        expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([
          { sessionId: SESSION_ONE },
          { sessionId: SESSION_TWO },
        ])
      })

      useSchemaIndexStore.getState().unregisterSession(SESSION_ONE)

      silenceConsole('error')

      useSettingsStore.setState({
        settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: 'changed-model' }),
      })
      await vi.waitFor(() => {
        expect(ipc.calls(BUILD_SCHEMA_INDEX_COMMAND)).toEqual([{ sessionId: SESSION_TWO }])
      })
    })

    it('handles rebuild failure during model change gracefully', async () => {
      const consoleSpy = silenceConsole('error')
      ipc.override(BUILD_SCHEMA_INDEX_COMMAND, () => {
        throw new Error('Rebuild failed')
      })

      useSettingsStore.setState({ settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: '' }) })
      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)

      await vi.waitFor(() => {
        expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([{ sessionId: SESSION_ONE }])
      })

      useSettingsStore.setState({
        settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: 'another-model' }),
      })

      await new Promise((resolve) => setTimeout(resolve, REBUILD_FAILURE_SETTLE_WAIT_MS))
      expect(consoleSpy).not.toHaveBeenCalled()
    })
  })

  describe('triggerBuild error with non-Error object', () => {
    it('handles non-Error rejection in triggerBuild', async () => {
      silenceConsole('error')
      ipc.override(BUILD_SCHEMA_INDEX_COMMAND, () => {
        throw 'string error'
      })

      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      await vi.waitFor(() => {
        expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([{ sessionId: SESSION_ONE }])
      })

      await useSchemaIndexStore.getState().triggerBuild(SESSION_ONE)

      const state = useSchemaIndexStore.getState()
      expect(state.connections[SESSION_ONE].status).toBe('error')
      expect(state.connections[SESSION_ONE].error).toBe('string error')
    })
  })

  describe('triggerInvalidation with non-Error object', () => {
    it('handles non-Error rejection in triggerInvalidation', async () => {
      const consoleSpy = silenceConsole('error')
      ipc.override(INVALIDATE_SCHEMA_INDEX_COMMAND, () => {
        throw 'string error'
      })

      await useSchemaIndexStore.getState().triggerInvalidation(SESSION_ONE, ['db.users'])
      expect(consoleSpy).not.toHaveBeenCalled()
    })
  })

  describe('forceRebuild', () => {
    it('calls forceRebuildSchemaIndex and checks status after', async () => {
      ipc.override(GET_INDEX_STATUS_COMMAND, () => ({ status: 'building' }))
      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      await vi.waitFor(() => {
        expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([{ sessionId: SESSION_ONE }])
      })
      ipc.override(GET_INDEX_STATUS_COMMAND, () => ({ status: 'building' }))

      await useSchemaIndexStore.getState().forceRebuild(SESSION_ONE)

      expect(ipc.calls(FORCE_REBUILD_COMMAND)).toEqual([{ sessionId: SESSION_ONE }])
      expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([
        { sessionId: SESSION_ONE },
        { sessionId: SESSION_ONE },
      ])
    })

    it('does nothing for unknown session', async () => {
      await useSchemaIndexStore.getState().forceRebuild('unknown-session')
      expect(ipc.calls(FORCE_REBUILD_COMMAND)).toEqual([])
    })

    it('sets error status when force rebuild fails', async () => {
      silenceConsole('error')
      ipc.override(FORCE_REBUILD_COMMAND, () => {
        throw new Error('Force rebuild failed')
      })

      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      await vi.waitFor(() => {
        expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([{ sessionId: SESSION_ONE }])
      })

      await useSchemaIndexStore.getState().forceRebuild(SESSION_ONE)

      const state = useSchemaIndexStore.getState()
      expect(state.connections[SESSION_ONE].status).toBe('error')
      expect(state.connections[SESSION_ONE].error).toBe('Force rebuild failed')
    })

    it('handles non-Error rejection in forceRebuild', async () => {
      silenceConsole('error')
      ipc.override(FORCE_REBUILD_COMMAND, () => {
        throw 'string error'
      })

      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      await vi.waitFor(() => {
        expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([{ sessionId: SESSION_ONE }])
      })

      await useSchemaIndexStore.getState().forceRebuild(SESSION_ONE)

      const state = useSchemaIndexStore.getState()
      expect(state.connections[SESSION_ONE].status).toBe('error')
      expect(state.connections[SESSION_ONE].error).toBe('string error')
    })

    it('updates status to not_configured when backend returns not_configured', async () => {
      ipc.override(GET_INDEX_STATUS_COMMAND, () => ({ status: 'not_configured' }))

      useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
      await vi.waitFor(() => {
        expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([{ sessionId: SESSION_ONE }])
      })

      await useSchemaIndexStore.getState().forceRebuild(SESSION_ONE)

      const state = useSchemaIndexStore.getState()
      expect(state.connections[SESSION_ONE].status).toBe('not_configured')
    })
  })
})
