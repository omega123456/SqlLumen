import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { useSessionRestoreStore } from '../../../stores/session-restore-store'
import { useConnectionStore } from '../../../stores/connection-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { useQueryStore } from '../../../stores/query-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { TEST_DATABASE } from '../../helpers/test-constants'
import {
  SESSION_RESTORE_KEY,
  TABLE_TABS_IN_BOTTOM_PANEL_KEY,
  PROFILE_ONE_ID,
  SESSION_ONE_ID,
  SAVED_CURSOR_COLUMN,
  activeSession,
  seedActiveSession,
  overrideSessionCommands,
  captureSavedSession,
  setUpSessionRestoreTest,
  cleanUpSessionRestoreTest,
} from './test-helpers'

beforeEach(() => {
  setUpSessionRestoreTest()
})
afterEach(() => {
  cleanUpSessionRestoreTest()
})

describe('useSessionRestoreStore — isEnabled', () => {
  it('reads the session.restore setting and defaults to enabled when it is missing', () => {
    useSettingsStore.setState({ settings: { [SESSION_RESTORE_KEY]: 'true' }, pendingChanges: {} })
    expect(useSessionRestoreStore.getState().isEnabled()).toBe(true)

    useSettingsStore.setState({ settings: { [SESSION_RESTORE_KEY]: 'false' }, pendingChanges: {} })
    expect(useSessionRestoreStore.getState().isEnabled()).toBe(false)

    useSettingsStore.setState({ settings: {}, pendingChanges: {} })
    expect(useSessionRestoreStore.getState().isEnabled()).toBe(true)
  })
})

describe('useSessionRestoreStore — saveSession', () => {
  it('serializes active connections and their tabs', async () => {
    const capture = captureSavedSession()
    seedActiveSession(SESSION_ONE_ID)

    const tabId = useWorkspaceStore.getState().openQueryTab(SESSION_ONE_ID, 'My query')
    useQueryStore.getState().setContent(tabId, 'SELECT * FROM users')
    useQueryStore
      .getState()
      .setCursorPosition(tabId, { lineNumber: 1, column: SAVED_CURSOR_COLUMN })

    await useSessionRestoreStore.getState().saveSession()

    const savedValue = capture.readRequired()
    const parsed = JSON.parse(savedValue)
    expect(parsed.version).toBe(1)
    expect(parsed.connections).toEqual([
      expect.objectContaining({
        profileId: PROFILE_ONE_ID,
        tabs: [
          expect.objectContaining({
            type: 'query-editor',
            sql: 'SELECT * FROM users',
            cursorLine: 1,
            cursorColumn: SAVED_CURSOR_COLUMN,
            label: 'My query',
          }),
        ],
      }),
    ])
  })

  it('serializes the active scoped bottom-panel table tab on query tabs', async () => {
    const capture = captureSavedSession()
    seedActiveSession(SESSION_ONE_ID)
    useSettingsStore.setState((state) => ({
      ...state,
      settings: {
        ...state.settings,
        [TABLE_TABS_IN_BOTTOM_PANEL_KEY]: 'true',
      },
    }))

    const queryTabId = useWorkspaceStore.getState().openQueryTab(SESSION_ONE_ID, 'My query')
    useWorkspaceStore.getState().openTab({
      type: 'table-data',
      label: 'users',
      connectionId: SESSION_ONE_ID,
      databaseName: TEST_DATABASE,
      objectName: 'users',
      objectType: 'table',
    })

    await useSessionRestoreStore.getState().saveSession()

    const parsed = JSON.parse(capture.readRequired())
    expect(parsed.connections[0].tabs[0]).toMatchObject({
      type: 'query-editor',
      tabId: queryTabId,
    })
    expect(parsed.connections[0].tabs[0].activeBottomPanelTableTabId).toBe(
      parsed.connections[0].tabs[1].tabId
    )
  })

  it('skips table-designer and object-editor tabs', async () => {
    const capture = captureSavedSession()
    seedActiveSession(SESSION_ONE_ID)

    useWorkspaceStore.getState().openQueryTab(SESSION_ONE_ID, 'Query 1')
    useWorkspaceStore.getState().openTab({
      type: 'table-designer',
      label: 'users',
      connectionId: SESSION_ONE_ID,
      mode: 'alter',
      databaseName: TEST_DATABASE,
      objectName: 'users',
    })

    await useSessionRestoreStore.getState().saveSession()

    const parsed = JSON.parse(capture.readRequired())
    expect(parsed.connections[0].tabs).toEqual([
      expect.objectContaining({ type: 'query-editor', label: 'Query 1' }),
    ])
  })

  it('does nothing when session restore is disabled', async () => {
    useSettingsStore.setState({
      settings: { [SESSION_RESTORE_KEY]: 'false' },
      pendingChanges: {},
    })

    let setCalled = false
    overrideSessionCommands({
      set_setting: () => {
        setCalled = true
        return null
      },
    })

    await useSessionRestoreStore.getState().saveSession()
    expect(setCalled).toBe(false)
  })

  it('serializes table-data tabs', async () => {
    const capture = captureSavedSession()
    seedActiveSession(SESSION_ONE_ID, { name: 'Test' })

    useWorkspaceStore.getState().openTab({
      type: 'table-data',
      label: 'testdb.users',
      connectionId: SESSION_ONE_ID,
      databaseName: TEST_DATABASE,
      objectName: 'users',
      objectType: 'view',
      parentQueryTabId: 'query-tab-1',
    })

    await useSessionRestoreStore.getState().saveSession()

    const parsed = JSON.parse(capture.readRequired())
    expect(parsed.connections[0].tabs).toEqual([
      expect.objectContaining({
        type: 'table-data',
        databaseName: TEST_DATABASE,
        tableName: 'users',
        parentQueryTabId: 'query-tab-1',
        objectType: 'view',
      }),
    ])
  })

  it('serializes history tabs', async () => {
    const capture = captureSavedSession()
    seedActiveSession(SESSION_ONE_ID, { name: 'Test' })

    useWorkspaceStore.getState().openHistoryTab(SESSION_ONE_ID)

    await useSessionRestoreStore.getState().saveSession()

    const parsed = JSON.parse(capture.readRequired())
    expect(parsed.connections[0].tabs).toEqual([expect.objectContaining({ type: 'history' })])
  })

  it('preserves renamed query labels and workspace order in saved session state', async () => {
    const capture = captureSavedSession()
    seedActiveSession(SESSION_ONE_ID, { name: 'Test' })

    const firstQueryTabId = useWorkspaceStore.getState().openQueryTab(SESSION_ONE_ID, 'Q1')
    const secondQueryTabId = useWorkspaceStore.getState().openQueryTab(SESSION_ONE_ID, 'Q2')
    useWorkspaceStore.getState().renameQueryTab(SESSION_ONE_ID, secondQueryTabId, 'Renamed Q2')
    useWorkspaceStore.getState().reorderWorkspaceTab(SESSION_ONE_ID, secondQueryTabId, 0)
    useWorkspaceStore.getState().setActiveTab(SESSION_ONE_ID, firstQueryTabId)

    await useSessionRestoreStore.getState().saveSession()

    const parsed = JSON.parse(capture.read() ?? '{}')
    expect(parsed.connections[0].tabs[0].type).toBe('query-editor')
    expect(parsed.connections[0].tabs[0].label).toBe('Renamed Q2')
    expect(parsed.connections[0].tabs[1].type).toBe('query-editor')
    expect(parsed.connections[0].tabs[1].label).toBe('Q1')
    expect(parsed.connections[0].activeTabIndex).toBe(1)
  })
})

describe('useSessionRestoreStore — saveSession with schema-info tabs', () => {
  it('serializes schema-info tabs correctly', async () => {
    const capture = captureSavedSession()
    seedActiveSession(SESSION_ONE_ID, { name: 'Test' })

    useWorkspaceStore.getState().openTab({
      type: 'schema-info',
      label: 'testdb.users',
      connectionId: SESSION_ONE_ID,
      databaseName: TEST_DATABASE,
      objectName: 'users',
      objectType: 'table',
    })

    await useSessionRestoreStore.getState().saveSession()

    const parsed = JSON.parse(capture.readRequired())
    expect(parsed.connections[0].tabs).toEqual([
      expect.objectContaining({
        type: 'schema-info',
        databaseName: TEST_DATABASE,
        objectName: 'users',
        objectType: 'table',
      }),
    ])
  })
})

describe('useSessionRestoreStore — active connection order persistence', () => {
  it('saves connections using normalized active connection order', async () => {
    const capture = captureSavedSession()

    useConnectionStore.setState({
      activeConnections: {
        'session-a': activeSession(
          'session-a',
          { id: 'profile-a', name: 'A', defaultDatabase: 'a' },
          { sessionDatabase: undefined }
        ),
        'session-b': activeSession(
          'session-b',
          { id: 'profile-b', name: 'B', defaultDatabase: 'b' },
          { sessionDatabase: undefined }
        ),
      },
      activeConnectionOrder: ['stale', 'session-b'],
      activeTabId: 'session-a',
    })

    await useSessionRestoreStore.getState().saveSession()

    const parsed = JSON.parse(capture.read() ?? '{}')
    expect(
      parsed.connections.map((connection: { profileId: string }) => connection.profileId)
    ).toEqual(['profile-b', 'profile-a'])
    expect(parsed.activeConnectionIndex).toBe(1)
  })
})
