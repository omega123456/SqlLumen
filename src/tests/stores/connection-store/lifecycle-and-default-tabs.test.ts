import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useConnectionStore } from '../../../stores/connection-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { ipc } from '../../ipc-mock'
import { TEST_DATABASE } from '../../helpers/test-constants'
import { makeActiveConnection, setUpConnectionStoreTest } from './test-helpers'

beforeEach(() => {
  setUpConnectionStoreTest()
})

describe('useConnectionStore — attachExistingConnection', () => {
  it('hydrates an existing runtime session without opening a new pool', async () => {
    const profile = makeActiveConnection('unused', 'profile-1', 'Existing Connection').profile
    useConnectionStore.setState({ savedConnections: [profile] })

    const attached = useConnectionStore.getState().attachExistingConnection({
      sessionId: 'session-existing',
      profileId: 'profile-1',
      status: 'reconnecting',
      serverVersion: '8.0.36',
      sessionDatabase: 'reporting',
    })

    expect(attached).toBe(true)
    expect(ipc.calls('open_connection')).toEqual([])
    expect(useConnectionStore.getState().activeConnections['session-existing']).toMatchObject({
      status: 'reconnecting',
      serverVersion: '8.0.36',
      sessionDatabase: 'reporting',
      profile: { id: 'profile-1' },
    })
    expect(
      useWorkspaceStore.getState().tabsByConnection['session-existing'].map((tab) => tab.type)
    ).toEqual(['history', 'processlist'])
  })

  it('leaves an unknown saved profile unattached', () => {
    expect(
      useConnectionStore.getState().attachExistingConnection({
        sessionId: 'orphan-session',
        profileId: 'missing-profile',
        status: 'connected',
        serverVersion: '8.0.36',
        sessionDatabase: null,
      })
    ).toBe(false)
    expect(useConnectionStore.getState().activeConnections).toEqual({})
  })
})

describe('useConnectionStore — Process List integration', () => {
  function setupActiveConnection() {
    useConnectionStore.setState({
      activeConnections: {
        'session-1': {
          id: 'session-1',
          profile: {
            id: 'profile-1',
            name: 'Test connection',
            host: 'localhost',
            port: 3306,
            username: 'root',
            hasPassword: true,
            defaultDatabase: TEST_DATABASE,
            sslMode: 'disabled',
            lastConnectedAt: null,
            sslCaPath: null,
            sslCertPath: null,
            sslKeyPath: null,
            color: null,
            groupId: null,
            readOnly: false,
            sortOrder: 0,
            connectTimeoutSecs: 10,
            keepaliveIntervalSecs: 60,
            createdAt: '2024-01-01T00:00:00Z',
            updatedAt: '2024-01-01T00:00:00Z',
          },
          sessionDatabase: TEST_DATABASE,
          status: 'connected',
          serverVersion: '8.0.0',
        },
      },
      activeTabId: 'session-1',
    })
  }

  it('closeConnection resets processlist store state', async () => {
    setupActiveConnection()
    // Open processlist tab and set some state
    useWorkspaceStore.getState().openProcessListTab('session-1')

    const { useProcessListStore } = await import('../../../stores/processlist-store')
    useProcessListStore.setState({
      rowsByConnection: {
        'session-1': [
          {
            id: 1,
            user: 'root',
            host: 'localhost',
            db: 'test',
            command: 'Query',
            time: 10,
            state: 'executing',
            info: 'SELECT 1',
          },
        ],
      },
      selectedIdsByConnection: { 'session-1': new Set([1]) },
    })

    await useConnectionStore.getState().closeConnection('session-1')

    expect(useProcessListStore.getState().rowsByConnection['session-1']).toBeUndefined()
    expect(useProcessListStore.getState().selectedIdsByConnection['session-1']).toBeUndefined()
  })
})

describe('useConnectionStore — openConnection creates default workspace tabs', () => {
  it('opens History, Process list and one blank, active query tab', async () => {
    // Set up a saved connection profile
    useConnectionStore.setState({
      savedConnections: [
        {
          id: 'profile-1',
          name: 'Test connection',
          host: 'localhost',
          port: 3306,
          username: 'root',
          hasPassword: true,
          defaultDatabase: TEST_DATABASE,
          sslMode: 'disabled',
          lastConnectedAt: null,
          sslCaPath: null,
          sslCertPath: null,
          sslKeyPath: null,
          color: null,
          groupId: null,
          readOnly: false,
          sortOrder: 0,
          connectTimeoutSecs: 10,
          keepaliveIntervalSecs: 60,
          createdAt: '2024-01-01T00:00:00Z',
          updatedAt: '2024-01-01T00:00:00Z',
        },
      ],
    })

    ipc.override('open_connection', () => ({ sessionId: 'session-1', serverVersion: '8.0.0' }))

    await useConnectionStore.getState().openConnection('profile-1')

    const tabs = useWorkspaceStore.getState().tabsByConnection['session-1']
    expect(tabs).toBeDefined()
    expect(tabs.map((tab) => tab.type)).toEqual(['history', 'processlist', 'query-editor'])
    expect(useWorkspaceStore.getState().activeTabByConnection['session-1']).toBe(tabs[2].id)
  })

  it('skips the blank query tab when asked not to open one', async () => {
    useConnectionStore.setState({
      savedConnections: [makeActiveConnection('session-1', 'profile-1', 'Test connection').profile],
    })
    ipc.override('open_connection', () => ({ sessionId: 'session-1', serverVersion: '8.0.0' }))

    await useConnectionStore.getState().openConnection('profile-1', { openQueryTab: false })

    const tabs = useWorkspaceStore.getState().tabsByConnection['session-1']
    expect(tabs.map((tab) => tab.type)).toEqual(['history', 'processlist'])
  })
})

describe('useConnectionStore — closeAllConnections', () => {
  it('closes every active connection and leaves no residual workspace tabs', async () => {
    useConnectionStore.setState({
      activeConnections: {
        'session-1': makeActiveConnection('session-1', 'profile-1', 'A'),
        'session-2': makeActiveConnection('session-2', 'profile-2', 'B'),
      },
      activeConnectionOrder: ['session-1', 'session-2'],
      activeTabId: 'session-1',
    })
    useWorkspaceStore.getState().openQueryTab('session-1')
    useWorkspaceStore.getState().openQueryTab('session-2')

    await useConnectionStore.getState().closeAllConnections()

    const state = useConnectionStore.getState()
    expect(state.activeConnections).toEqual({})
    expect(state.activeConnectionOrder).toEqual([])
    expect(state.activeTabId).toBeNull()
    expect(useWorkspaceStore.getState().tabsByConnection['session-1']).toBeUndefined()
    expect(useWorkspaceStore.getState().tabsByConnection['session-2']).toBeUndefined()
  })

  it('reports failure when not every targeted connection closes', async () => {
    useConnectionStore.setState({
      activeConnections: {
        'session-1': makeActiveConnection('session-1', 'profile-1', 'A'),
        'session-2': makeActiveConnection('session-2', 'profile-2', 'B'),
      },
      activeConnectionOrder: ['session-1', 'session-2'],
      activeTabId: 'session-1',
    })

    const originalCloseConnection = useConnectionStore.getState().closeConnection
    const closeConnectionSpy = vi
      .fn(originalCloseConnection)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)

    useConnectionStore.setState({
      closeConnection: closeConnectionSpy,
    })

    const allClosed = await useConnectionStore.getState().closeAllConnections({ force: true })

    expect(allClosed).toBe(false)
    expect(closeConnectionSpy.mock.calls).toEqual([
      ['session-1', { force: true }],
      ['session-2', { force: true }],
    ])
  })
})
