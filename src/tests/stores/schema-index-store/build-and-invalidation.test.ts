import { describe, it, expect, vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { silenceConsole } from '../../helpers/console-test-utils'
import { useSchemaIndexStore } from '../../../stores/schema-index-store'
import { PROFILE_ONE } from './store.fixtures'
import {
  BUILD_SCHEMA_INDEX_COMMAND,
  FORCE_REBUILD_COMMAND,
  GET_INDEX_STATUS_COMMAND,
  INVALIDATE_SCHEMA_INDEX_COMMAND,
  registerSchemaIndexSetup,
  SESSION_ONE,
  SESSION_TWO,
} from './test-helpers'

registerSchemaIndexSetup()

describe('useSchemaIndexStore build and invalidation', () => {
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

      const firstBuild = useSchemaIndexStore.getState().triggerBuild(SESSION_ONE)
      const secondBuild = useSchemaIndexStore.getState().triggerBuild(SESSION_TWO)
      await Promise.all([firstBuild, secondBuild])
      expect(ipc.calls(BUILD_SCHEMA_INDEX_COMMAND)).toEqual([{ sessionId: SESSION_ONE }])
    })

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
