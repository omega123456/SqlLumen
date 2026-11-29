import { describe, it, expect, beforeEach } from 'vitest'
import { useConnectionStore } from '../../../stores/connection-store'
import {
  makeActiveConnection,
  setUpConnectionStoreTest,
  mockSavedConnection,
  mockSavedConnection2,
  setUpConnectionSessionsTest,
} from './test-helpers'

beforeEach(() => {
  setUpConnectionStoreTest()
})

describe('useConnectionStore — explicit active connection order lifecycle', () => {
  it('removes closed sessions from explicit order and activates next by order', async () => {
    useConnectionStore.setState({
      activeConnections: {
        'session-1': makeActiveConnection('session-1', 'profile-1', 'A'),
        'session-2': makeActiveConnection('session-2', 'profile-2', 'B'),
      },
      activeConnectionOrder: ['session-2', 'session-1'],
      activeTabId: 'session-2',
    })

    await useConnectionStore.getState().closeConnection('session-2')

    expect(useConnectionStore.getState().activeConnectionOrder).toEqual(['session-1'])
    expect(useConnectionStore.getState().activeTabId).toBe('session-1')
  })

  it('reorders active sessions by insert index', () => {
    useConnectionStore.setState({
      activeConnections: {
        'session-1': makeActiveConnection('session-1', 'profile-1', 'A'),
        'session-2': makeActiveConnection('session-2', 'profile-2', 'B'),
      },
      activeConnectionOrder: ['session-1', 'session-2'],
      activeTabId: 'session-1',
    })

    useConnectionStore.getState().reorderActiveConnection('session-2', 0)

    expect(useConnectionStore.getState().activeConnectionOrder).toEqual(['session-2', 'session-1'])
    expect(useConnectionStore.getState().activeTabId).toBe('session-1')
  })
})

describe('connection store sessions', () => {
  beforeEach(() => {
    setUpConnectionSessionsTest()
  })

  describe('useConnectionStore — active connection order normalization', () => {
    it('normalizes missing order values and renders every active session once', () => {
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
        activeConnectionOrder: [],
      })

      useConnectionStore.getState().normalizeActiveConnectionOrder()

      expect(useConnectionStore.getState().activeConnectionOrder).toEqual(['sess-1', 'sess-2'])
    })

    it('drops stale and duplicate ids during normalization', () => {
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
        activeConnectionOrder: ['stale', 'sess-2', 'sess-2', 'sess-1'],
      })

      useConnectionStore.getState().normalizeActiveConnectionOrder()

      expect(useConnectionStore.getState().activeConnectionOrder).toEqual(['sess-2', 'sess-1'])
    })

    it('reorders without changing active selection', () => {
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

      useConnectionStore.getState().reorderActiveConnection('sess-2', 0)

      expect(useConnectionStore.getState().activeConnectionOrder).toEqual(['sess-2', 'sess-1'])
      expect(useConnectionStore.getState().activeTabId).toBe('sess-1')
    })
  })
})
