import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { ipc } from '../../ipc-mock'
import { useSessionRestoreStore } from '../../../stores/session-restore-store'
import { useConnectionStore } from '../../../stores/connection-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { useQueryStore } from '../../../stores/query-store'
import { TEST_DATABASE, TEST_TAB_ID } from '../../helpers/test-constants'
import {
  SESSION_STATE_KEY,
  savedProfile,
  activeSession,
  overrideSavedState,
  savedSessionState,
  setUpSessionRestoreTest,
  cleanUpSessionRestoreTest,
} from './test-helpers'
import { NATIVE_SESSIONS_WITH_DUPLICATES_AND_ORPHAN } from './session-restore-store.fixtures'

beforeEach(() => {
  setUpSessionRestoreTest()
})
afterEach(() => {
  cleanUpSessionRestoreTest()
})

describe('useSessionRestoreStore — connectByProfileId edge cases', () => {
  it('returns null when openConnection succeeds but no new session ID appears', async () => {
    const frontendLogs: Array<{ level?: unknown; message?: unknown }> = []

    const savedState = savedSessionState([
      {
        profileId: 'profile-1',
        activeTabIndex: 0,
        tabs: [{ type: 'query-editor', tabId: TEST_TAB_ID, sql: 'SELECT 1', label: 'Q' }],
      },
    ])

    overrideSavedState(savedState, {
      log_frontend: (args) => {
        frontendLogs.push({ level: args?.level, message: args?.message })
        return undefined
      },
      open_connection: () => ({ sessionId: 'already-existing', serverVersion: '8.0.0' }),
    })

    useConnectionStore.setState({
      savedConnections: [savedProfile()],
      activeConnections: {
        'already-existing': activeSession('already-existing'),
      },
    })

    await useSessionRestoreStore.getState().restoreSession()

    expect(frontendLogs).toContainEqual({
      level: 'warn',
      message: expect.stringContaining('Could not find new session ID'),
    })
  })
})

describe('useSessionRestoreStore — native session reconciliation', () => {
  it('reattaches duplicate saved sessions, appends unmatched sessions, and ignores orphans', async () => {
    const savedState = savedSessionState(
      [
        {
          profileId: 'profile-1',
          activeTabIndex: 0,
          tabs: [{ type: 'query-editor', tabId: 'saved-a', sql: 'SELECT "a"' }],
        },
        {
          profileId: 'profile-1',
          activeTabIndex: 0,
          tabs: [{ type: 'query-editor', tabId: 'saved-z', sql: 'SELECT "z"' }],
        },
      ],
      1
    )
    const frontendLogs: string[] = []
    overrideSavedState(savedState, {
      list_connections: () => [
        savedProfile({ id: 'profile-1', name: 'profile-1' }),
        savedProfile({ id: 'profile-extra', name: 'profile-extra' }),
      ],
      list_open_connection_sessions: () => NATIVE_SESSIONS_WITH_DUPLICATES_AND_ORPHAN,
      open_connection: () => {
        throw new Error('must not open a duplicate pool')
      },
      log_frontend: (args) => {
        frontendLogs.push(String(args?.message ?? ''))
        return undefined
      },
    })

    await useSessionRestoreStore.getState().restoreSession()

    expect(ipc.calls('open_connection')).toEqual([])
    expect(useConnectionStore.getState().activeConnectionOrder).toEqual([
      'session-a',
      'session-z',
      'session-extra',
    ])
    expect(useConnectionStore.getState().activeTabId).toBe('session-z')
    const restoredSql = Object.values(useQueryStore.getState().tabs).map((tab) => tab.content)
    expect(restoredSql).toEqual(expect.arrayContaining(['SELECT "a"', 'SELECT "z"']))
    expect(
      useWorkspaceStore.getState().tabsByConnection['session-extra'].map((tab) => tab.type)
    ).toEqual(['history', 'processlist'])
    expect(useConnectionStore.getState().activeConnections['session-orphan']).toBeUndefined()
    expect(ipc.calls('close_connection')).toEqual([])
    expect(frontendLogs.some((message) => message.includes('session-orphan'))).toBe(true)
    expect(useSessionRestoreStore.getState().hasIncompleteRestore).toBe(false)
  })

  it('opens only saved connections that have no matching native session', async () => {
    const savedState = savedSessionState([
      { profileId: 'profile-1', activeTabIndex: 0, tabs: [] },
      { profileId: 'profile-2', activeTabIndex: 0, tabs: [] },
    ])
    overrideSavedState(savedState, {
      list_connections: () => [
        savedProfile({ id: 'profile-1', name: 'profile-1' }),
        savedProfile({ id: 'profile-2', name: 'profile-2' }),
      ],
      list_open_connection_sessions: () => [
        {
          sessionId: 'session-existing',
          profileId: 'profile-1',
          status: 'connected',
          serverVersion: '8.0.36',
          sessionDatabase: TEST_DATABASE,
        },
      ],
      open_connection: () => ({ sessionId: 'session-new', serverVersion: '8.0.36' }),
    })

    await useSessionRestoreStore.getState().restoreSession()

    expect(ipc.calls('open_connection')).toEqual([
      { payload: { profileId: 'profile-2', password: null } },
    ])
    expect(useConnectionStore.getState().activeConnectionOrder).toEqual([
      'session-existing',
      'session-new',
    ])
    expect(useSessionRestoreStore.getState().hasIncompleteRestore).toBe(false)
  })

  it('retains the saved workspace when every connection fails to restore', async () => {
    const savedState = savedSessionState([{ profileId: 'profile-1', activeTabIndex: 0, tabs: [] }])
    const frontendLogs: string[] = []
    overrideSavedState(savedState, {
      list_connections: () => [savedProfile({ id: 'profile-1', name: 'profile-1' })],
      open_connection: () => {
        throw new Error('VPN unavailable')
      },
      log_frontend: (args) => {
        frontendLogs.push(String(args?.message ?? ''))
        return undefined
      },
    })

    await useSessionRestoreStore.getState().restoreSession()

    expect(useSessionRestoreStore.getState().canPersistSession()).toBe(false)
    expect(
      frontendLogs.filter((message) => message.includes('saved workspace was retained'))
    ).toEqual([expect.stringContaining('Restored 0 of 1 saved connections')])
  })

  it('blocks persistence after a partial restore and resumes after a successful retry', async () => {
    const savedState = savedSessionState([
      { profileId: 'profile-1', activeTabIndex: 0, tabs: [] },
      { profileId: 'profile-2', activeTabIndex: 0, tabs: [] },
    ])
    let retry = false
    let savedSessionWrites = 0
    overrideSavedState(savedState, {
      set_setting: (args) => {
        if (args?.key === SESSION_STATE_KEY) savedSessionWrites += 1
        return null
      },
      list_connections: () => [
        savedProfile({ id: 'profile-1', name: 'profile-1' }),
        savedProfile({ id: 'profile-2', name: 'profile-2' }),
      ],
      list_open_connection_sessions: () =>
        retry
          ? [
              {
                sessionId: 'session-profile-1',
                profileId: 'profile-1',
                status: 'connected',
                serverVersion: '8.0.36',
                sessionDatabase: TEST_DATABASE,
              },
            ]
          : [],
      open_connection: (args) => {
        const profileId = String(args?.profileId)
        const isUnreachableProfile = profileId === 'profile-2' && !retry
        if (isUnreachableProfile) throw new Error('VPN unavailable')
        return { sessionId: `session-${profileId}`, serverVersion: '8.0.36' }
      },
    })

    await useSessionRestoreStore.getState().restoreSession()
    expect(useSessionRestoreStore.getState().hasIncompleteRestore).toBe(true)
    await useSessionRestoreStore.getState().saveSession()
    expect(savedSessionWrites).toBe(0)

    retry = true
    await useSessionRestoreStore.getState().restoreFromState(savedState)
    expect(useSessionRestoreStore.getState().hasIncompleteRestore).toBe(false)
    await useSessionRestoreStore.getState().saveSession()
    expect(savedSessionWrites).toBe(1)
  })
})
