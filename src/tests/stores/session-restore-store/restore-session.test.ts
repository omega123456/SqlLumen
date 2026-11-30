import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { requireDefined } from '../../helpers/assertion-utils'
import { useSessionRestoreStore } from '../../../stores/session-restore-store'
import { useConnectionStore } from '../../../stores/connection-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { useQueryStore } from '../../../stores/query-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { TEST_TAB_ID } from '../../helpers/test-constants'
import {
  SESSION_RESTORE_KEY,
  PROFILE_ONE_ID,
  RESTORED_SESSION_ONE_ID,
  SERVER_VERSION,
  RESTORED_CURSOR_POSITION,
  twoProfiles,
  overrideSessionCommands,
  overrideSavedState,
  savedSessionState,
  setUpSessionRestoreTest,
  cleanUpSessionRestoreTest,
} from './test-helpers'

beforeEach(() => {
  setUpSessionRestoreTest()
})
afterEach(() => {
  cleanUpSessionRestoreTest()
})

describe('useSessionRestoreStore — restoreSession', () => {
  it('restores connections and query tabs from saved state', async () => {
    const savedState = savedSessionState([
      {
        profileId: 'profile-1',
        activeTabIndex: 0,
        tabs: [
          {
            type: 'query-editor',
            tabId: 'old-tab-1',
            sql: 'SELECT * FROM users',
            cursorLine: RESTORED_CURSOR_POSITION.lineNumber,
            cursorColumn: RESTORED_CURSOR_POSITION.column,
            label: 'Restored Query',
          },
        ],
      },
    ])

    overrideSavedState(savedState)

    await useSessionRestoreStore.getState().restoreSession()

    expect(useSessionRestoreStore.getState().isRestoring).toBe(false)
    expect(useSessionRestoreStore.getState().restoreError).toBeNull()

    const connStore = useConnectionStore.getState()
    expect(Object.keys(connStore.activeConnections)).toContain('session-profile-1')

    const workspaceTabs =
      useWorkspaceStore.getState().tabsByConnection[RESTORED_SESSION_ONE_ID] ?? []
    expect(workspaceTabs.map((tab) => ({ type: tab.type, label: tab.label }))).toEqual([
      { type: 'query-editor', label: 'Restored Query' },
      { type: 'history', label: 'History' },
      { type: 'processlist', label: 'Process list' },
    ])
    const queryTab = requireDefined(
      workspaceTabs.find((tab) => tab.type === 'query-editor'),
      'queryTab'
    )

    const queryState = useQueryStore.getState().tabs[queryTab.id]
    expect(queryState).toBeDefined()
    expect(queryState.content).toBe('SELECT * FROM users')
    expect(queryState.cursorPosition).toEqual(RESTORED_CURSOR_POSITION)
  })

  it('restores active connection using saved activeConnectionIndex', async () => {
    const savedState = savedSessionState(
      [
        { profileId: 'profile-2', activeTabIndex: 0, tabs: [] },
        { profileId: 'profile-1', activeTabIndex: 0, tabs: [] },
      ],
      0
    )

    overrideSavedState(savedState, {
      list_connections: () => twoProfiles(),
      open_connection: (args) => ({
        sessionId: `session-${String(args?.profileId)}`,
        serverVersion: '8.0.0',
      }),
    })

    await useSessionRestoreStore.getState().restoreSession()

    expect(useConnectionStore.getState().activeTabId).toBe('session-profile-2')
  })

  it('leaves the saved active session as the globally visible workspace after restoring multiple sessions', async () => {
    const savedState = savedSessionState(
      [
        { profileId: 'profile-2', activeTabIndex: 0, tabs: [] },
        { profileId: 'profile-1', activeTabIndex: 0, tabs: [] },
      ],
      0
    )

    overrideSavedState(savedState, {
      list_connections: () => twoProfiles(),
      open_connection: (args) => ({
        sessionId: `session-${String(args?.profileId)}`,
        serverVersion: '8.0.0',
      }),
    })

    await useSessionRestoreStore.getState().restoreSession()

    expect(useConnectionStore.getState().activeTabId).toBe('session-profile-2')
    expect(useWorkspaceStore.getState().visibleConnectionSessionId).toBe('session-profile-2')
  })

  it('preserves saved active connection position when earlier restore entries fail', async () => {
    const savedState = savedSessionState(
      [
        { profileId: 'missing-profile', activeTabIndex: 0, tabs: [] },
        { profileId: 'profile-2', activeTabIndex: 0, tabs: [] },
        { profileId: 'profile-1', activeTabIndex: 0, tabs: [] },
      ],
      1
    )

    overrideSavedState(savedState, {
      list_connections: () => twoProfiles(),
      open_connection: (args) => ({
        sessionId: `session-${String(args?.profileId)}`,
        serverVersion: '8.0.0',
      }),
    })

    await useSessionRestoreStore.getState().restoreSession()

    expect(useConnectionStore.getState().activeTabId).toBe('session-profile-2')
  })

  it('does nothing when session restore is disabled', async () => {
    useSettingsStore.setState({
      settings: { [SESSION_RESTORE_KEY]: 'false' },
      pendingChanges: {},
    })

    await useSessionRestoreStore.getState().restoreSession()
    expect(useSessionRestoreStore.getState().isRestoring).toBe(false)

    const connStore = useConnectionStore.getState()
    expect(connStore.activeConnections).toEqual({})
  })

  it('does nothing when no saved state exists', async () => {
    overrideSessionCommands({
      get_setting: () => null,
      list_connections: () => [],
    })

    await useSessionRestoreStore.getState().restoreSession()
    expect(useSessionRestoreStore.getState().isRestoring).toBe(false)
    expect(useConnectionStore.getState().activeConnections).toEqual({})
  })

  it('shows error toast when connection fails but does not crash', async () => {
    const savedState = savedSessionState([
      {
        profileId: 'nonexistent-profile',
        activeTabIndex: 0,
        tabs: [{ type: 'query-editor', tabId: TEST_TAB_ID, sql: 'SELECT 1' }],
      },
    ])

    overrideSavedState(savedState, {
      list_connections: () => [],
    })

    await useSessionRestoreStore.getState().restoreSession()

    expect(useSessionRestoreStore.getState().isRestoring).toBe(false)
    expect(useConnectionStore.getState().activeConnections).toEqual({})
  })

  it('handles connection failure with error toast gracefully', async () => {
    const savedState = savedSessionState([
      {
        profileId: PROFILE_ONE_ID,
        activeTabIndex: 0,
        tabs: [{ type: 'query-editor', tabId: TEST_TAB_ID, sql: 'SELECT 1' }],
      },
    ])

    overrideSavedState(savedState, {
      open_connection: () => {
        throw new Error('Connection refused')
      },
    })

    await useSessionRestoreStore.getState().restoreSession()

    expect(useSessionRestoreStore.getState().isRestoring).toBe(false)
    expect(useConnectionStore.getState().activeConnections).toEqual({})
  })

  it('does not open duplicate connections when called twice concurrently (StrictMode guard)', async () => {
    let openConnectionCount = 0

    const savedState = savedSessionState([
      {
        profileId: PROFILE_ONE_ID,
        activeTabIndex: 0,
        tabs: [{ type: 'query-editor', tabId: 'old-tab-1', sql: 'SELECT 1', label: 'Tab 1' }],
      },
    ])

    overrideSavedState(savedState, {
      open_connection: () => {
        openConnectionCount++
        return {
          sessionId: `session-profile-1-${openConnectionCount}`,
          serverVersion: SERVER_VERSION,
        }
      },
    })

    const first = useSessionRestoreStore.getState().restoreSession()
    const second = useSessionRestoreStore.getState().restoreSession()
    await Promise.all([first, second])

    expect(openConnectionCount).toBe(1)

    const activeIds = Object.keys(useConnectionStore.getState().activeConnections)
    expect(activeIds).toEqual(['session-profile-1-1'])
  })

  it('tracks activeTabIndex correctly when restoring multiple tabs', async () => {
    const savedState = savedSessionState([
      {
        profileId: PROFILE_ONE_ID,
        activeTabIndex: 1,
        tabs: [
          { type: 'query-editor', tabId: 'old-tab-1', sql: 'SELECT 1', label: 'Tab 1' },
          { type: 'query-editor', tabId: 'old-tab-2', sql: 'SELECT 2', label: 'Tab 2' },
        ],
      },
    ])

    overrideSavedState(savedState)

    await useSessionRestoreStore.getState().restoreSession()

    const workspaceTabs =
      useWorkspaceStore.getState().tabsByConnection[RESTORED_SESSION_ONE_ID] ?? []
    const queryTabs = workspaceTabs.filter((tab) => tab.type === 'query-editor')
    expect(queryTabs.map((tab) => tab.label)).toEqual(['Tab 1', 'Tab 2'])
    const activeTabId =
      useWorkspaceStore.getState().activeTabByConnection[RESTORED_SESSION_ONE_ID] ?? null
    expect(activeTabId).toBe(queryTabs[1].id)
  })
})
