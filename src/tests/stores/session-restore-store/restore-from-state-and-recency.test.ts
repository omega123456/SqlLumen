import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { resetSettingsStore, settingsWith } from '../../helpers/settings-test-utils'
import { useSessionRestoreStore } from '../../../stores/session-restore-store'
import { useConnectionStore } from '../../../stores/connection-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { groupWorkspaceTabsByStack } from '../../../lib/workspace-tab-stacks'
import {
  SESSION_RESTORE_KEY,
  TABLE_TABS_IN_BOTTOM_PANEL_KEY,
  PROFILE_ONE_ID,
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

describe('useSessionRestoreStore — restoreFromState', () => {
  it('reconnects and rebuilds tabs from a given SessionState', async () => {
    overrideSessionCommands({
      open_connection: () => ({ sessionId: 'session-profile-1', serverVersion: '8.0.0' }),
    })

    const state = savedSessionState([
      {
        profileId: 'profile-1',
        activeTabIndex: 0,
        tabs: [
          {
            type: 'query-editor',
            tabId: 'old-tab-1',
            sql: 'SELECT 42',
            label: 'Direct Restore',
          },
        ],
      },
    ])

    await useSessionRestoreStore.getState().restoreFromState(state)

    expect(useSessionRestoreStore.getState().isRestoring).toBe(false)
    const connStore = useConnectionStore.getState()
    expect(Object.keys(connStore.activeConnections)).toContain('session-profile-1')
    const tabs = useWorkspaceStore.getState().tabsByConnection['session-profile-1'] ?? []
    expect(tabs.some((tab) => tab.type === 'query-editor')).toBe(true)
  })

  it('returns early for an empty state without reconnecting', async () => {
    let openCount = 0
    overrideSessionCommands({
      open_connection: () => {
        openCount++
        return { sessionId: 'session-x', serverVersion: '8.0.0' }
      },
    })

    await useSessionRestoreStore.getState().restoreFromState({ version: 1, connections: [] })

    expect(openCount).toBe(0)
    expect(useSessionRestoreStore.getState().isRestoring).toBe(false)
  })

  it('honors the isRestoring re-entrancy guard', async () => {
    useSessionRestoreStore.setState({ isRestoring: true })
    let openCount = 0
    overrideSessionCommands({
      open_connection: () => {
        openCount++
        return { sessionId: 'session-x', serverVersion: '8.0.0' }
      },
    })

    await useSessionRestoreStore
      .getState()
      .restoreFromState(
        savedSessionState([{ profileId: 'profile-1', activeTabIndex: 0, tabs: [] }])
      )

    expect(openCount).toBe(0)
  })

  it('restoreSession loads session.state and delegates to restoreFromState', async () => {
    const savedState = savedSessionState([
      {
        profileId: 'profile-1',
        activeTabIndex: 0,
        tabs: [{ type: 'query-editor', tabId: 'old-1', sql: 'SELECT 1', label: 'Launch Restore' }],
      },
    ])
    overrideSavedState(savedState)

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection['session-profile-1'] ?? []
    expect(tabs.some((tab) => tab.type === 'query-editor')).toBe(true)
  })
})

describe('useSessionRestoreStore — runtime stack recency', () => {
  it('does not seed stack recency from restore order', async () => {
    resetSettingsStore(
      settingsWith({
        [SESSION_RESTORE_KEY]: 'true',
        [TABLE_TABS_IN_BOTTOM_PANEL_KEY]: 'false',
      })
    )

    const state = savedSessionState(
      [
        {
          profileId: PROFILE_ONE_ID,
          activeTabIndex: 1,
          tabs: [
            { type: 'query-editor', tabId: 'saved-query-1', sql: 'SELECT 1', label: 'Query 1' },
            {
              type: 'schema-info',
              tabId: 'saved-schema-1',
              databaseName: 'db',
              objectName: 'users',
              objectType: 'table',
            },
            { type: 'query-editor', tabId: 'saved-query-2', sql: 'SELECT 2', label: 'Query 2' },
          ],
        },
      ],
      0
    )

    await useSessionRestoreStore.getState().restoreFromState(state)

    const [sessionId] = Object.keys(useConnectionStore.getState().activeConnections)
    const restoredTabs = useWorkspaceStore.getState().tabsByConnection[sessionId] ?? []

    expect(groupWorkspaceTabsByStack(restoredTabs)).toMatchObject([
      { key: 'queries' },
      { key: 'schema' },
    ])
    expect(useWorkspaceStore.getState().stackRecencyByConnection[sessionId]).toBeUndefined()
  })

  it('resets stack recency again when restore fails', async () => {
    resetSettingsStore(
      settingsWith({
        [SESSION_RESTORE_KEY]: 'true',
        [TABLE_TABS_IN_BOTTOM_PANEL_KEY]: 'false',
      })
    )

    const workspaceStore = useWorkspaceStore.getState()
    const resetStackRecencySpy = vi.spyOn(workspaceStore, 'resetStackRecency')
    const fetchSavedConnections = vi.fn(async () => {
      throw new Error('load failed')
    })
    useConnectionStore.setState({
      fetchSavedConnections: fetchSavedConnections,
    })

    const state = savedSessionState(
      [
        {
          profileId: PROFILE_ONE_ID,
          activeTabIndex: 0,
          tabs: [{ type: 'query-editor', tabId: 'saved-query-1', sql: 'SELECT 1', label: 'Q1' }],
        },
      ],
      0
    )

    await useSessionRestoreStore.getState().restoreFromState(state)

    expect(useWorkspaceStore.getState().stackRecencyByConnection).toEqual({})
    expect(useSessionRestoreStore.getState().restoreError).toBe('load failed')
    expect(fetchSavedConnections).toHaveBeenCalledExactlyOnceWith()
    expect(resetStackRecencySpy.mock.calls).toEqual([[], []])
  })
})
