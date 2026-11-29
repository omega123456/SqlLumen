import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useConnectionStore } from '../../../stores/connection-store'
import { ipc } from '../../ipc-mock'
import { silenceConsole } from '../../helpers/console-test-utils'
import {
  setUpConnectionStoreTest,
  mockSavedConnection,
  setUpConnectionSessionsTest,
} from './test-helpers'

beforeEach(() => {
  setUpConnectionStoreTest()
})

describe('connection store sessions', () => {
  beforeEach(() => {
    setUpConnectionSessionsTest()
  })

  describe('useConnectionStore — updateDefaultDatabase', () => {
    it('updates defaultDatabase in-memory and persists via IPC', async () => {
      useConnectionStore.setState({
        savedConnections: [mockSavedConnection],
        activeConnections: {
          'sess-1': {
            id: 'sess-1',
            profile: mockSavedConnection,
            status: 'connected',
            serverVersion: '8.0.35',
          },
        },
      })
      ipc.override('update_connection', () => null)

      await useConnectionStore.getState().updateDefaultDatabase('sess-1', 'new_db')

      const state = useConnectionStore.getState()
      expect(state.activeConnections['sess-1'].profile.defaultDatabase).toBe('new_db')
      expect(state.savedConnections[0].defaultDatabase).toBe('new_db')
    })

    it('updates all active sessions sharing the same profile', async () => {
      useConnectionStore.setState({
        savedConnections: [mockSavedConnection],
        activeConnections: {
          'sess-1': {
            id: 'sess-1',
            profile: mockSavedConnection,
            status: 'connected',
            serverVersion: '8.0.35',
          },
          'sess-2': {
            id: 'sess-2',
            profile: mockSavedConnection,
            status: 'connected',
            serverVersion: '8.0.35',
          },
        },
      })
      ipc.override('update_connection', () => null)

      await useConnectionStore.getState().updateDefaultDatabase('sess-1', 'new_db')

      const state = useConnectionStore.getState()
      expect(state.activeConnections['sess-1'].profile.defaultDatabase).toBe('new_db')
      expect(state.activeConnections['sess-2'].profile.defaultDatabase).toBe('new_db')
    })

    it('reverts in-memory state when IPC persistence fails', async () => {
      useConnectionStore.setState({
        savedConnections: [mockSavedConnection],
        activeConnections: {
          'sess-1': {
            id: 'sess-1',
            profile: mockSavedConnection,
            status: 'connected',
            serverVersion: '8.0.35',
          },
        },
      })

      const consoleSpy = silenceConsole('error')
      ipc.override('update_connection', () => {
        throw new Error('IPC write failed')
      })

      await useConnectionStore.getState().updateDefaultDatabase('sess-1', 'new_db')

      const state = useConnectionStore.getState()
      expect(state.activeConnections['sess-1'].profile.defaultDatabase).toBe(
        mockSavedConnection.defaultDatabase
      )
      expect(state.savedConnections[0].defaultDatabase).toBe(mockSavedConnection.defaultDatabase)
      expect(consoleSpy).not.toHaveBeenCalled()
    })
  })

  describe('useConnectionStore — setActiveDatabase', () => {
    it('updates only the targeted active session and calls select_database IPC', async () => {
      useConnectionStore.setState({
        activeConnections: {
          'sess-1': {
            id: 'sess-1',
            profile: mockSavedConnection,
            status: 'connected',
            serverVersion: '8.0.35',
          },
          'sess-2': {
            id: 'sess-2',
            profile: mockSavedConnection,
            status: 'connected',
            serverVersion: '8.0.35',
          },
        },
      })

      const selectDatabaseSpy = vi.fn()
      ipc.override('select_database', () => {
        selectDatabaseSpy()
        return null
      })

      await useConnectionStore.getState().setActiveDatabase('sess-1', 'analytics_db')

      const state = useConnectionStore.getState()
      expect(state.activeConnections['sess-1'].sessionDatabase).toBe('analytics_db')
      expect(state.activeConnections['sess-1'].profile.defaultDatabase).toBe(
        mockSavedConnection.defaultDatabase
      )
      expect(state.activeConnections['sess-2'].sessionDatabase).toBeUndefined()
      expect(selectDatabaseSpy.mock.calls).toEqual([[]])
    })

    it('reverts the session database when select_database IPC fails', async () => {
      useConnectionStore.setState({
        activeConnections: {
          'sess-1': {
            id: 'sess-1',
            profile: mockSavedConnection,
            status: 'connected',
            serverVersion: '8.0.35',
          },
        },
      })

      ipc.override('select_database', () => {
        throw new Error('USE failed')
      })

      await useConnectionStore.getState().setActiveDatabase('sess-1', 'analytics_db')

      expect(useConnectionStore.getState().activeConnections['sess-1'].sessionDatabase).toBe(
        mockSavedConnection.defaultDatabase
      )
    })
  })
})
