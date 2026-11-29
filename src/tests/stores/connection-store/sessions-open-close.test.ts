import { describe, it, expect, beforeEach } from 'vitest'
import { useConnectionStore } from '../../../stores/connection-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { ipc } from '../../ipc-mock'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import {
  setUpConnectionStoreTest,
  mockSavedConnection,
  mockSavedConnection2,
  mockGroup,
  setUpConnectionSessionsTest,
} from './test-helpers'

beforeEach(() => {
  setUpConnectionStoreTest()
})

describe('connection store sessions', () => {
  beforeEach(() => {
    setUpConnectionSessionsTest()
  })

  // --- Tests ---

  describe('useConnectionStore — initial state', () => {
    it('has correct initial state', () => {
      const state = useConnectionStore.getState()
      expect(state.savedConnections).toEqual([])
      expect(state.connectionGroups).toEqual([])
      expect(state.activeConnections).toEqual({})
      expect(state.activeConnectionOrder).toEqual([])
      expect(state.activeTabId).toBeNull()
      expect(state.error).toBeNull()
    })
  })

  describe('useConnectionStore — fetchSavedConnections', () => {
    it('loads connections and groups from backend', async () => {
      ipc.override('list_connections', () => [mockSavedConnection])
      ipc.override('list_connection_groups', () => [mockGroup])

      await useConnectionStore.getState().fetchSavedConnections()

      const state = useConnectionStore.getState()
      expect(state.savedConnections).toEqual([mockSavedConnection])
      expect(state.connectionGroups).toEqual([mockGroup])
      expect(state.error).toBeNull()
    })

    it('sets error on IPC failure', async () => {
      ipc.override('list_connections', () => {
        throw new Error('Database error')
      })

      await useConnectionStore.getState().fetchSavedConnections()

      const state = useConnectionStore.getState()
      expect(state.error).toBe('Database error')
    })

    it('clears previous error on success', async () => {
      useConnectionStore.setState({ error: 'previous error' })
      ipc.override('list_connections', () => [])
      ipc.override('list_connection_groups', () => [])

      await useConnectionStore.getState().fetchSavedConnections()
      expect(useConnectionStore.getState().error).toBeNull()
    })
  })

  describe('useConnectionStore — openConnection', () => {
    it('adds to activeConnections and sets activeTabId', async () => {
      useConnectionStore.setState({ savedConnections: [mockSavedConnection] })
      ipc.override('open_connection', () => ({
        sessionId: 'sess-1',
        serverVersion: '8.0.35',
        lastConnectedAt: null,
      }))

      await useConnectionStore.getState().openConnection(TEST_CONNECTION_ID)

      const state = useConnectionStore.getState()
      expect(state.activeConnections['sess-1']).toEqual({
        id: 'sess-1',
        profile: mockSavedConnection,
        sessionDatabase: mockSavedConnection.defaultDatabase,
        status: 'connected',
        serverVersion: '8.0.35',
      })
      expect(state.activeTabId).toBe('sess-1')
      expect(state.activeConnectionOrder).toEqual(['sess-1'])
      expect(state.error).toBeNull()
    })

    it('opens multiple sessions for the same saved profile', async () => {
      useConnectionStore.setState({ savedConnections: [mockSavedConnection] })
      let sessionCounter = 0
      ipc.override('open_connection', () => {
        sessionCounter += 1
        return { sessionId: `sess-${sessionCounter}`, serverVersion: '8.0.35' }
      })

      await useConnectionStore.getState().openConnection(TEST_CONNECTION_ID)
      await useConnectionStore.getState().openConnection(TEST_CONNECTION_ID)

      const state = useConnectionStore.getState()
      expect(Object.keys(state.activeConnections).sort()).toEqual(['sess-1', 'sess-2'])
      expect(state.activeConnections['sess-1'].profile.id).toBe(TEST_CONNECTION_ID)
      expect(state.activeConnections['sess-2'].profile.id).toBe(TEST_CONNECTION_ID)
      expect(state.activeTabId).toBe('sess-2')
      expect(state.activeConnectionOrder).toEqual(['sess-1', 'sess-2'])
    })

    it('sets error when profile not found in savedConnections', async () => {
      useConnectionStore.setState({ savedConnections: [] })

      await expect(useConnectionStore.getState().openConnection('missing-id')).rejects.toThrow(
        "Connection profile 'missing-id' not found"
      )

      const state = useConnectionStore.getState()
      expect(state.error).toBe("Connection profile 'missing-id' not found")
      expect(state.activeConnections).toEqual({})
    })

    it('sets error on IPC failure', async () => {
      useConnectionStore.setState({ savedConnections: [mockSavedConnection] })
      ipc.override('open_connection', () => {
        throw new Error('Connection refused')
      })

      await expect(
        useConnectionStore.getState().openConnection(TEST_CONNECTION_ID)
      ).rejects.toThrow('Connection refused')

      const state = useConnectionStore.getState()
      expect(state.error).toBe('Connection refused')
      expect(state.activeConnections).toEqual({})
    })
  })

  describe('useConnectionStore — closeConnection', () => {
    it('removes from activeConnections', async () => {
      useConnectionStore.setState({
        activeConnections: {
          'sess-1': {
            id: 'sess-1',
            profile: mockSavedConnection,
            status: 'connected',
            serverVersion: '8.0.35',
          },
        },
        activeConnectionOrder: ['sess-1'],
        activeTabId: 'sess-1',
      })
      ipc.override('close_connection', () => null)

      await useConnectionStore.getState().closeConnection('sess-1')

      const state = useConnectionStore.getState()
      expect(state.activeConnections).toEqual({})
    })

    it('switches activeTabId to another connection when closing active tab', async () => {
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
            profile: mockSavedConnection2,
            status: 'connected',
            serverVersion: '8.0.35',
          },
        },
        activeConnectionOrder: ['sess-1', 'sess-2'],
        activeTabId: 'sess-1',
      })
      ipc.override('close_connection', () => null)

      await useConnectionStore.getState().closeConnection('sess-1')

      const state = useConnectionStore.getState()
      expect(state.activeTabId).toBe('sess-2')
    })

    it('sets activeTabId to null when closing the last connection', async () => {
      useConnectionStore.setState({
        activeConnections: {
          'sess-1': {
            id: 'sess-1',
            profile: mockSavedConnection,
            status: 'connected',
            serverVersion: '8.0.35',
          },
        },
        activeConnectionOrder: ['sess-1'],
        activeTabId: 'sess-1',
      })
      ipc.override('close_connection', () => null)

      await useConnectionStore.getState().closeConnection('sess-1')

      const state = useConnectionStore.getState()
      expect(state.activeTabId).toBeNull()
    })

    it('does not change activeTabId when closing a non-active tab', async () => {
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
            profile: mockSavedConnection2,
            status: 'connected',
            serverVersion: '8.0.35',
          },
        },
        activeConnectionOrder: ['sess-1', 'sess-2'],
        activeTabId: 'sess-1',
      })
      ipc.override('close_connection', () => null)

      await useConnectionStore.getState().closeConnection('sess-2')

      const state = useConnectionStore.getState()
      expect(state.activeTabId).toBe('sess-1')
    })

    it('sets error on IPC failure', async () => {
      useConnectionStore.setState({
        activeConnections: {
          'sess-1': {
            id: 'sess-1',
            profile: mockSavedConnection,
            status: 'connected',
            serverVersion: '8.0.35',
          },
        },
        activeConnectionOrder: ['sess-1'],
        activeTabId: 'sess-1',
      })
      ipc.override('close_connection', () => {
        throw new Error('Close failed')
      })

      await useConnectionStore.getState().closeConnection('sess-1')

      const state = useConnectionStore.getState()
      expect(state.error).toBe('Close failed')
      // Connection should still be in activeConnections since IPC failed
      expect(state.activeConnections['sess-1']).toBeDefined()
    })
  })

  describe('useConnectionStore — switchTab', () => {
    it('sets activeTabId', () => {
      useConnectionStore.getState().switchTab('sess-2')
      expect(useConnectionStore.getState().activeTabId).toBe('sess-2')
    })

    it('marks the switched-to session as the globally visible workspace', () => {
      useConnectionStore.getState().switchTab('sess-2')
      expect(useWorkspaceStore.getState().visibleConnectionSessionId).toBe('sess-2')
    })
  })
})
