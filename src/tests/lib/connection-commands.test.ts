import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ipc } from '../ipc-mock'
import {
  saveConnection,
  getConnection,
  listConnections,
  updateConnection,
  deleteConnection,
  createConnectionGroup,
  listConnectionGroups,
  updateConnectionGroup,
  deleteConnectionGroup,
  testConnection,
  openConnection,
  closeConnection,
  getConnectionStatus,
  listOpenConnectionSessions,
} from '../../lib/connection-commands'
import { TEST_CONNECTION_ID } from '../helpers/test-constants'
import { SAMPLE_FORM_DATA, SUCCESSFUL_TEST_RESULT } from './connection-commands.fixtures'

beforeEach(() => {
  vi.clearAllMocks()
})

describe('connection profile commands', () => {
  it('saves and updates a profile with an empty password sent as null and an optional clearPassword', async () => {
    ipc.override('save_connection', () => 'new-uuid-123')

    expect(await saveConnection(SAMPLE_FORM_DATA)).toBe('new-uuid-123')
    await saveConnection({ ...SAMPLE_FORM_DATA, password: '' })
    await updateConnection('abc', SAMPLE_FORM_DATA)
    await updateConnection('abc', { ...SAMPLE_FORM_DATA, password: '' }, { clearPassword: true })

    expect(ipc.calls('save_connection')).toEqual([
      { data: { ...SAMPLE_FORM_DATA, password: 'secret', sortOrder: 0 } },
      { data: expect.objectContaining({ password: null }) },
    ])
    expect(ipc.payloads('update_connection')).toEqual([
      {
        id: 'abc',
        data: { ...SAMPLE_FORM_DATA, password: 'secret', clearPassword: false, sortOrder: 0 },
      },
      {
        id: 'abc',
        data: expect.objectContaining({ password: null, clearPassword: true }),
      },
    ])
  })

  it('tests a connection with only the test-relevant fields and the saved profile id', async () => {
    ipc.override('test_connection', () => SUCCESSFUL_TEST_RESULT)

    expect(await testConnection(SAMPLE_FORM_DATA, 'conn-42')).toEqual(SUCCESSFUL_TEST_RESULT)

    expect(ipc.calls('test_connection')).toEqual([
      {
        input: {
          host: 'localhost',
          port: SAMPLE_FORM_DATA.port,
          username: 'root',
          password: 'secret',
          profileId: 'conn-42',
          defaultDatabase: 'mydb',
          sslMode: 'disabled',
          sslCaPath: null,
          sslCertPath: null,
          sslKeyPath: null,
          connectTimeoutSecs: SAMPLE_FORM_DATA.connectTimeoutSecs,
        },
      },
    ])
  })

  it('sends plain ids and names for the lookup, group and session commands', async () => {
    const connections = [
      { id: '1', name: 'A' },
      { id: '2', name: 'B' },
    ]
    const groups = [{ id: '1', name: 'Prod' }]
    ipc.override('get_connection', () => connections[0])
    ipc.override('list_connections', () => connections)
    ipc.override('create_connection_group', () => 'group-uuid-123')
    ipc.override('list_connection_groups', () => groups)
    ipc.override('open_connection', () => ({ sessionId: 'sess-1', serverVersion: '8.0.35' }))
    ipc.override('get_connection_status', () => 'connected')

    expect(await getConnection('abc')).toEqual(connections[0])
    expect(await listConnections()).toEqual(connections)
    expect(await createConnectionGroup('Production')).toBe('group-uuid-123')
    expect(await listConnectionGroups()).toEqual(groups)
    expect(await openConnection(TEST_CONNECTION_ID)).toEqual({
      sessionId: 'sess-1',
      serverVersion: '8.0.35',
    })
    expect(await getConnectionStatus(TEST_CONNECTION_ID)).toBe('connected')
    await deleteConnection('abc')
    await updateConnectionGroup({ id: 'grp-1', name: 'New name', color: '#3366ff' })
    await deleteConnectionGroup('grp-1')
    await closeConnection(TEST_CONNECTION_ID)

    expect(ipc.calls('get_connection')).toEqual([{ id: 'abc' }])
    expect(ipc.calls('create_connection_group')).toEqual([{ name: 'Production' }])
    expect(ipc.calls('open_connection')).toEqual([
      { payload: { profileId: TEST_CONNECTION_ID, password: null } },
    ])
    expect(ipc.calls('get_connection_status')).toEqual([{ connectionId: TEST_CONNECTION_ID }])
    expect(ipc.calls('delete_connection')).toEqual([{ id: 'abc' }])
    expect(ipc.payloads('update_connection_group')).toEqual([
      { id: 'grp-1', name: 'New name', color: '#3366ff' },
    ])
    expect(ipc.calls('delete_connection_group')).toEqual([{ id: 'grp-1' }])
    expect(ipc.calls('close_connection')).toEqual([{ connectionId: TEST_CONNECTION_ID }])
  })

  it('returns an empty list and a null status from the default fixtures and unknown connections', async () => {
    ipc.override('get_connection_status', () => null)

    expect(await listConnections()).toEqual([])
    expect(await listConnectionGroups()).toEqual([])
    expect(await getConnectionStatus('unknown')).toBeNull()
  })
})

describe('listOpenConnectionSessions', () => {
  it('returns the native registry sessions', async () => {
    const sessions = [
      {
        sessionId: 'session-1',
        profileId: 'profile-1',
        status: 'reconnecting' as const,
        serverVersion: '8.0.35',
        sessionDatabase: 'reporting',
      },
    ]
    ipc.override('list_open_connection_sessions', () => sessions)

    await expect(listOpenConnectionSessions()).resolves.toEqual(sessions)
    expect(ipc.calls('list_open_connection_sessions')).toEqual([{}])
  })
})
