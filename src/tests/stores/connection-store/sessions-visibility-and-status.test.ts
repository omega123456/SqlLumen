import { describe, it, expect, beforeEach } from 'vitest'
import { useConnectionStore } from '../../../stores/connection-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { seedVisibleConnection } from '../../helpers/workspace-test-utils'
import { ipc } from '../../ipc-mock'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import {
  setUpConnectionStoreTest,
  mockSavedConnection,
  mockSavedConnection2,
  setUpConnectionSessionsTest,
} from './test-helpers'

beforeEach(() => {
  setUpConnectionStoreTest()
})

describe('connection store sessions', () => {
  beforeEach(() => {
    setUpConnectionSessionsTest()
  })

  describe('useConnectionStore — visible workspace coordination', () => {
    it('marks a newly opened session as the globally visible workspace', async () => {
      useConnectionStore.setState({ savedConnections: [mockSavedConnection] })
      ipc.override('open_connection', () => ({ sessionId: 'sess-1', serverVersion: '8.0.35' }))

      await useConnectionStore.getState().openConnection(TEST_CONNECTION_ID)

      expect(useWorkspaceStore.getState().visibleConnectionSessionId).toBe('sess-1')
    })

    it('moves visibility to the most recently opened session', async () => {
      useConnectionStore.setState({ savedConnections: [mockSavedConnection] })
      let sessionCounter = 0
      ipc.override('open_connection', () => {
        sessionCounter += 1
        return { sessionId: `sess-${sessionCounter}`, serverVersion: '8.0.35' }
      })

      await useConnectionStore.getState().openConnection(TEST_CONNECTION_ID)
      await useConnectionStore.getState().openConnection(TEST_CONNECTION_ID)

      expect(useWorkspaceStore.getState().visibleConnectionSessionId).toBe('sess-2')
    })

    it('reveals the fallback session as visible when closing the active session', async () => {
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
      seedVisibleConnection('sess-1')
      ipc.override('close_connection', () => null)

      await useConnectionStore.getState().closeConnection('sess-1')

      expect(useConnectionStore.getState().activeTabId).toBe('sess-2')
      expect(useWorkspaceStore.getState().visibleConnectionSessionId).toBe('sess-2')
    })

    it('clears the visible workspace when closing the last session', async () => {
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
      seedVisibleConnection('sess-1')
      ipc.override('close_connection', () => null)

      await useConnectionStore.getState().closeConnection('sess-1')

      expect(useConnectionStore.getState().activeTabId).toBeNull()
      expect(useWorkspaceStore.getState().visibleConnectionSessionId).toBe('')
    })

    it('does not change the visible workspace when closing a background session', async () => {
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
      seedVisibleConnection('sess-1')
      ipc.override('close_connection', () => null)

      await useConnectionStore.getState().closeConnection('sess-2')

      expect(useConnectionStore.getState().activeTabId).toBe('sess-1')
      expect(useWorkspaceStore.getState().visibleConnectionSessionId).toBe('sess-1')
    })
  })

  describe('useConnectionStore — updateConnectionStatus', () => {
    it('updates the status of a matching active connection', () => {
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

      useConnectionStore.getState().updateConnectionStatus({
        connectionId: 'sess-1',
        status: 'reconnecting',
      })

      expect(useConnectionStore.getState().activeConnections['sess-1'].status).toBe('reconnecting')
    })

    it('does nothing for unknown connection id', () => {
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

      useConnectionStore.getState().updateConnectionStatus({
        connectionId: 'unknown-id',
        status: 'disconnected',
      })

      // sess-1 should be unchanged
      expect(useConnectionStore.getState().activeConnections['sess-1'].status).toBe('connected')
    })
  })

  describe('useConnectionStore — clearError', () => {
    it('sets error to null', () => {
      useConnectionStore.setState({ error: 'some error' })
      useConnectionStore.getState().clearError()
      expect(useConnectionStore.getState().error).toBeNull()
    })
  })

  describe('useConnectionStore — setupEventListeners', () => {
    it('returns an unlisten function', async () => {
      const unlisten = await useConnectionStore.getState().setupEventListeners()
      expect(unlisten).toEqual(expect.any(Function))
    })

    it('is idempotent — calling twice only registers once', async () => {
      await useConnectionStore.getState().setupEventListeners()

      const firstUnlisten = await useConnectionStore.getState().setupEventListeners()
      expect(firstUnlisten).toBeUndefined()
    })

    it('event handler calls updateConnectionStatus with event payload', async () => {
      // Set up an active connection so updateConnectionStatus has something to update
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

      await useConnectionStore.getState().setupEventListeners()

      await ipc.emit('connection-status-changed', {
        connectionId: 'sess-1',
        status: 'disconnected',
        message: 'Lost connection',
      })

      expect(useConnectionStore.getState().activeConnections['sess-1'].status).toBe('disconnected')
    })
  })
})
