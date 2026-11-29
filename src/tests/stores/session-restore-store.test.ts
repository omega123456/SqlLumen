import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { ipc, payloadOfArgs } from '../ipc-mock'
import { requireDefined } from '../helpers/assertion-utils'
import {
  makeActiveConnection,
  makeSavedConnection,
  resetConnectionStore,
} from '../helpers/connection-test-utils'
import { resetSettingsStore, settingsWith } from '../helpers/settings-test-utils'
import { tauriTestWindow } from '../helpers/tauri-window-test-utils'
import {
  _setLoadTauriWindowApiForTests,
  _resetSessionPersistenceForTests,
  registerCloseHandler,
  registerPreCloseHook,
  SESSION_AUTOSAVE_INTERVAL_MS,
  useSessionRestoreStore,
} from '../../stores/session-restore-store'
import type { SessionState } from '../../lib/session-restore-commands'
import { useConnectionStore, _resetListenersSetup } from '../../stores/connection-store'
import { useWorkspaceStore } from '../../stores/workspace-store'
import { resetWorkspaceStore } from '../helpers/workspace-test-utils'
import { useQueryStore } from '../../stores/query-store'
import { useSettingsStore } from '../../stores/settings-store'
import { useTableDataStore } from '../../stores/table-data-store'
import { groupWorkspaceTabsByStack } from '../../lib/workspace-tab-stacks'
import type { ActiveConnection, SavedConnection } from '../../types/connection'
import { TEST_DATABASE, TEST_TAB_ID } from '../helpers/test-constants'

type SessionCommandHandler = (args?: Record<string, unknown>) => unknown

const SESSION_RESTORE_KEY = 'session.restore'
const SESSION_STATE_KEY = 'session.state'
const TABLE_TABS_IN_BOTTOM_PANEL_KEY = 'results.tableTabsInBottomPanel'
const PROFILE_ONE_ID = 'profile-1'
const PROFILE_TWO_ID = 'profile-2'
const SESSION_ONE_ID = 'session-1'
const RESTORED_SESSION_ONE_ID = 'session-profile-1'
const SERVER_VERSION = '8.0.0'
const SAVED_CURSOR_COLUMN = 10
const RESTORED_CURSOR_POSITION = { lineNumber: 2, column: 5 }

function savedProfile(overrides: Partial<SavedConnection> = {}): SavedConnection {
  return makeSavedConnection({
    id: PROFILE_ONE_ID,
    name: 'Test MySQL',
    defaultDatabase: TEST_DATABASE,
    color: null,
    keepaliveIntervalSecs: 60,
    createdAt: '2024-01-01T00:00:00Z',
    updatedAt: '2024-01-01T00:00:00Z',
    ...overrides,
  })
}

function activeSession(
  sessionId = SESSION_ONE_ID,
  profileOverrides: Partial<SavedConnection> = {},
  connectionOverrides: Partial<ActiveConnection> = {}
): ActiveConnection {
  return makeActiveConnection({
    id: sessionId,
    profile: savedProfile(profileOverrides),
    sessionDatabase: TEST_DATABASE,
    serverVersion: SERVER_VERSION,
    ...connectionOverrides,
  })
}

function seedActiveSession(
  sessionId = SESSION_ONE_ID,
  profileOverrides: Partial<SavedConnection> = {}
): void {
  useConnectionStore.setState({
    activeConnections: {
      [sessionId]: activeSession(sessionId, profileOverrides),
    },
  })
}

function twoProfiles(): SavedConnection[] {
  return [
    savedProfile({ id: PROFILE_ONE_ID, name: 'Test MySQL 1', sortOrder: 0 }),
    savedProfile({ id: PROFILE_TWO_ID, name: 'Test MySQL 2', sortOrder: 1 }),
  ]
}

const DEFAULT_SESSION_HANDLERS: Record<string, SessionCommandHandler> = {
  log_frontend: () => undefined,
  get_all_settings: () => ({
    theme: 'system',
    [SESSION_RESTORE_KEY]: 'true',
    [SESSION_STATE_KEY]: 'null',
  }),
  get_setting: () => null,
  set_setting: () => null,
  list_connections: () => [savedProfile()],
  list_connection_groups: () => [],
  list_open_connection_sessions: () => [],
  open_connection: (args) => ({
    sessionId: `session-${String(args?.profileId ?? args?.id ?? 'unknown')}`,
    serverVersion: SERVER_VERSION,
  }),
  close_connection: () => null,
  evict_results: () => null,
  'plugin:event|listen': () => () => {},
  'plugin:event|unlisten': () => undefined,
}

function overrideSessionCommands(overrides: Record<string, SessionCommandHandler> = {}): void {
  const handlers: Record<string, SessionCommandHandler> = {
    ...DEFAULT_SESSION_HANDLERS,
    ...overrides,
  }
  for (const [commandName, handler] of Object.entries(handlers)) {
    ipc.override(commandName, (args) => {
      const request = args && 'payload' in args ? payloadOfArgs(args) : args
      return handler(request)
    })
  }
}

function captureSavedSession(): {
  read: () => string | null
  readRequired: () => string
} {
  let savedValue: string | null = null
  overrideSessionCommands({
    set_setting: (args) => {
      if (args?.key === SESSION_STATE_KEY) {
        savedValue = String(args.value)
      }
      return null
    },
  })
  return {
    read: () => savedValue,
    readRequired: () => requireDefined(savedValue, 'saved session JSON'),
  }
}

function overrideSavedState(
  savedState: unknown,
  extraOverrides: Record<string, SessionCommandHandler> = {}
): void {
  overrideSessionCommands({
    get_setting: (args) => (args?.key === SESSION_STATE_KEY ? JSON.stringify(savedState) : null),
    open_connection: () => ({ sessionId: RESTORED_SESSION_ONE_ID, serverVersion: SERVER_VERSION }),
    ...extraOverrides,
  })
}

function savedSessionState(
  connections: SessionState['connections'],
  activeConnectionIndex?: number
): SessionState {
  if (activeConnectionIndex === undefined) {
    return { version: 1, connections: connections }
  }
  return { version: 1, activeConnectionIndex: activeConnectionIndex, connections: connections }
}

function ensureMockTauriInternals(): void {
  const targetWindow = tauriTestWindow()
  if (targetWindow.__TAURI_INTERNALS__) return
  targetWindow.__TAURI_INTERNALS__ = {}
}

function resetRestoreTestStores(): void {
  useSessionRestoreStore.setState(useSessionRestoreStore.getInitialState(), true)
  resetConnectionStore()
  resetWorkspaceStore()
  useQueryStore.setState({ tabs: {} })
  useTableDataStore.setState({ tabs: {} })
  resetSettingsStore({ [SESSION_RESTORE_KEY]: 'true' })
  _resetListenersSetup()
  _resetSessionPersistenceForTests()
}

beforeEach(() => {
  resetRestoreTestStores()
  overrideSessionCommands()
})

afterEach(() => {
  _resetSessionPersistenceForTests()
  vi.useRealTimers()
  delete tauriTestWindow().__TAURI_INTERNALS__
  vi.restoreAllMocks()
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
            cursorLine: 2,
            cursorColumn: 5,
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

describe('useSessionRestoreStore — restoreSession for non-query tab types', () => {
  it('restores table-data tabs', async () => {
    overrideSavedState(
      savedSessionState([
        {
          profileId: 'profile-1',
          activeTabIndex: 0,
          tabs: [
            {
              type: 'table-data',
              tabId: 'old-td-1',
              databaseName: TEST_DATABASE,
              tableName: 'users',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection['session-profile-1'] ?? []
    const tableDataTab = requireDefined(
      tabs.find((tab) => tab.type === 'table-data'),
      'tableDataTab'
    )
    expect(tableDataTab.databaseName).toBe(TEST_DATABASE)
    expect(tableDataTab.objectName).toBe('users')
    expect(tableDataTab.objectType).toBe('table')
  })

  it('restores scoped table-data tabs under their restored parent query tab', async () => {
    resetSettingsStore(settingsWith({ [TABLE_TABS_IN_BOTTOM_PANEL_KEY]: 'true' }))

    overrideSavedState(
      savedSessionState([
        {
          profileId: 'profile-1',
          activeTabIndex: 0,
          tabs: [
            {
              type: 'query-editor',
              tabId: 'old-query-1',
              sql: 'SELECT 1',
              label: 'Query 1',
              activeBottomPanelTableTabId: 'old-table-1',
            },
            {
              type: 'table-data',
              tabId: 'old-table-1',
              databaseName: TEST_DATABASE,
              tableName: 'users',
              parentQueryTabId: 'old-query-1',
              objectType: 'view',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection['session-profile-1'] ?? []
    const queryTab = requireDefined(
      tabs.find((tab) => tab.type === 'query-editor'),
      'queryTab'
    )
    const tableTab = tabs.find((tab) => tab.type === 'table-data')

    expect(tableTab).toMatchObject({
      type: 'table-data',
      parentQueryTabId: queryTab.id,
      objectType: 'view',
    })
    expect(useWorkspaceStore.getState().activeTabByConnection['session-profile-1']).toBe(
      queryTab.id
    )
    expect(useQueryStore.getState().getTabState(queryTab.id).activeBottomPanelItem).toEqual({
      type: 'table-data',
      tabId: tableTab?.id,
    })
  })

  it('restores same-table scoped tabs independently under different query tabs', async () => {
    resetSettingsStore(settingsWith({ [TABLE_TABS_IN_BOTTOM_PANEL_KEY]: 'true' }))

    overrideSavedState(
      savedSessionState([
        {
          profileId: 'profile-1',
          activeTabIndex: 0,
          tabs: [
            {
              type: 'query-editor',
              tabId: 'old-query-1',
              sql: 'SELECT * FROM users LIMIT 10',
              label: 'Query 1',
              activeBottomPanelTableTabId: 'old-table-1',
            },
            {
              type: 'table-data',
              tabId: 'old-table-1',
              databaseName: TEST_DATABASE,
              tableName: 'users',
              parentQueryTabId: 'old-query-1',
            },
            {
              type: 'query-editor',
              tabId: 'old-query-2',
              sql: 'SELECT * FROM users ORDER BY id DESC',
              label: 'Query 2',
              activeBottomPanelTableTabId: 'old-table-2',
            },
            {
              type: 'table-data',
              tabId: 'old-table-2',
              databaseName: TEST_DATABASE,
              tableName: 'users',
              parentQueryTabId: 'old-query-2',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection[RESTORED_SESSION_ONE_ID] ?? []
    const queryTabs = tabs.filter((tab) => tab.type === 'query-editor')
    const tableTabs = tabs.filter((tab) => tab.type === 'table-data')

    expect(queryTabs.map((tab) => tab.label)).toEqual(['Query 1', 'Query 2'])
    expect(
      tableTabs.map((tab) => ({
        type: tab.type,
        databaseName: tab.databaseName,
        objectName: tab.objectName,
        parentQueryTabId: tab.parentQueryTabId,
      }))
    ).toEqual(
      queryTabs.map((queryTab) => ({
        type: 'table-data',
        databaseName: TEST_DATABASE,
        objectName: 'users',
        parentQueryTabId: queryTab.id,
      }))
    )

    for (const queryTab of queryTabs) {
      const scopedChild = tableTabs.find((tab) => tab.parentQueryTabId === queryTab.id)
      expect(useQueryStore.getState().getTabState(queryTab.id).activeBottomPanelItem).toEqual({
        type: 'table-data',
        tabId: scopedChild?.id,
      })
    }
  })

  it('restores scoped table-data tabs as standalone when bottom-panel tabs are disabled', async () => {
    resetSettingsStore(settingsWith({ [TABLE_TABS_IN_BOTTOM_PANEL_KEY]: 'false' }))

    overrideSavedState(
      savedSessionState([
        {
          profileId: 'profile-1',
          activeTabIndex: 1,
          tabs: [
            {
              type: 'query-editor',
              tabId: 'old-query-1',
              sql: 'SELECT 1',
              label: 'Query 1',
              activeBottomPanelTableTabId: 'old-table-1',
            },
            {
              type: 'table-data',
              tabId: 'old-table-1',
              databaseName: TEST_DATABASE,
              tableName: 'users',
              parentQueryTabId: 'old-query-1',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection['session-profile-1'] ?? []
    const queryTab = requireDefined(
      tabs.find((tab) => tab.type === 'query-editor'),
      'queryTab'
    )
    const tableTab = tabs.find((tab) => tab.type === 'table-data')

    expect(tableTab).toMatchObject({
      type: 'table-data',
      parentQueryTabId: undefined,
    })
    expect(useWorkspaceStore.getState().activeTabByConnection['session-profile-1']).toBe(
      tableTab?.id
    )
    expect(useQueryStore.getState().getTabState(queryTab.id).activeBottomPanelItem).toEqual({
      type: 'result',
    })
  })

  it('deduplicates restored standalone and flattened scoped table-data tabs when bottom-panel tabs are disabled', async () => {
    resetSettingsStore(settingsWith({ [TABLE_TABS_IN_BOTTOM_PANEL_KEY]: 'false' }))

    overrideSavedState(
      savedSessionState([
        {
          profileId: 'profile-1',
          activeTabIndex: 2,
          tabs: [
            {
              type: 'query-editor',
              tabId: 'old-query-1',
              sql: 'SELECT 1',
              label: 'Query 1',
              activeBottomPanelTableTabId: 'old-table-scoped',
            },
            {
              type: 'table-data',
              tabId: 'old-table-standalone',
              databaseName: TEST_DATABASE,
              tableName: 'users',
            },
            {
              type: 'table-data',
              tabId: 'old-table-scoped',
              databaseName: TEST_DATABASE,
              tableName: 'users',
              parentQueryTabId: 'old-query-1',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection[RESTORED_SESSION_ONE_ID] ?? []
    const tableTabs = tabs.filter((tab) => tab.type === 'table-data')

    expect(tableTabs).toEqual([
      expect.objectContaining({
        type: 'table-data',
        parentQueryTabId: undefined,
        databaseName: TEST_DATABASE,
        objectName: 'users',
      }),
    ])
    expect(useWorkspaceStore.getState().activeTabByConnection[RESTORED_SESSION_ONE_ID]).toBe(
      tableTabs[0].id
    )
  })

  it('restores scoped table-data tabs as standalone when the parent query tab is missing', async () => {
    overrideSavedState(
      savedSessionState([
        {
          profileId: 'profile-1',
          activeTabIndex: 0,
          tabs: [
            {
              type: 'table-data',
              tabId: 'old-table-1',
              databaseName: TEST_DATABASE,
              tableName: 'users',
              parentQueryTabId: 'missing-query',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tableTab = useWorkspaceStore
      .getState()
      .tabsByConnection['session-profile-1']?.find((tab) => tab.type === 'table-data')
    expect(tableTab?.type).toBe('table-data')
    expect(tableTab?.parentQueryTabId).toBeUndefined()
  })

  it('restores schema-info tabs', async () => {
    overrideSavedState(
      savedSessionState([
        {
          profileId: 'profile-1',
          activeTabIndex: 0,
          tabs: [
            {
              type: 'schema-info',
              tabId: 'old-si-1',
              databaseName: TEST_DATABASE,
              objectName: 'orders',
              objectType: 'table',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection['session-profile-1'] ?? []
    const schemaTab = requireDefined(
      tabs.find((tab) => tab.type === 'schema-info'),
      'schemaTab'
    )
    expect(schemaTab.databaseName).toBe(TEST_DATABASE)
    expect(schemaTab.objectName).toBe('orders')
  })

  it('restores history tabs', async () => {
    overrideSavedState(
      savedSessionState([
        {
          profileId: 'profile-1',
          activeTabIndex: 0,
          tabs: [
            {
              type: 'history',
              tabId: 'old-hf-1',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection['session-profile-1'] ?? []
    const hfTab = tabs.find((tab) => tab.type === 'history')
    expect(hfTab).toBeDefined()
  })

  it('restores mixed tab types and sets correct active tab', async () => {
    overrideSavedState(
      savedSessionState([
        {
          profileId: 'profile-1',
          activeTabIndex: 1,
          tabs: [
            {
              type: 'query-editor',
              tabId: 'old-qe-1',
              sql: 'SELECT 1',
              label: 'Query 1',
            },
            {
              type: 'table-data',
              tabId: 'old-td-1',
              databaseName: TEST_DATABASE,
              tableName: 'products',
            },
            {
              type: 'schema-info',
              tabId: 'old-si-1',
              databaseName: TEST_DATABASE,
              objectName: 'orders',
              objectType: 'view',
            },
            {
              type: 'history',
              tabId: 'old-hf-1',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection[RESTORED_SESSION_ONE_ID] ?? []
    const tableDataTabs = tabs.filter((tab) => tab.type === 'table-data')
    expect(tabs.map((tab) => tab.type)).toEqual([
      'query-editor',
      'table-data',
      'schema-info',
      'history',
      'processlist',
    ])

    const activeTabId =
      useWorkspaceStore.getState().activeTabByConnection[RESTORED_SESSION_ONE_ID] ?? null
    expect(activeTabId).toBe(tableDataTabs[0].id)
  })

  it('restores renamed query labels and restored tab order', async () => {
    overrideSavedState(
      savedSessionState([
        {
          profileId: PROFILE_ONE_ID,
          activeTabIndex: 1,
          tabs: [
            {
              type: 'query-editor',
              tabId: 'old-q2',
              sql: 'SELECT 2',
              label: 'Renamed Q2',
            },
            {
              type: 'query-editor',
              tabId: 'old-q1',
              sql: 'SELECT 1',
              label: 'Q1',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection[RESTORED_SESSION_ONE_ID] ?? []
    const queryTabs = tabs.filter((tab) => tab.type === 'query-editor')
    expect(queryTabs.map((tab) => tab.label)).toEqual(['Renamed Q2', 'Q1'])
    const activeTabId = useWorkspaceStore.getState().activeTabByConnection[RESTORED_SESSION_ONE_ID]
    expect(activeTabId).toBe(queryTabs[1].id)
  })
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
      list_open_connection_sessions: () => [
        {
          sessionId: 'session-a',
          profileId: 'profile-1',
          status: 'reconnecting',
          serverVersion: '8.0.36',
          sessionDatabase: 'db-a',
        },
        {
          sessionId: 'session-extra',
          profileId: 'profile-extra',
          status: 'connected',
          serverVersion: '8.0.36',
          sessionDatabase: null,
        },
        {
          sessionId: 'session-orphan',
          profileId: 'profile-missing',
          status: 'connected',
          serverVersion: '8.0.36',
          sessionDatabase: null,
        },
        {
          sessionId: 'session-z',
          profileId: 'profile-1',
          status: 'disconnected',
          serverVersion: '8.0.36',
          sessionDatabase: 'db-z',
        },
      ],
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
        if (profileId === 'profile-2' && !retry) throw new Error('VPN unavailable')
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

describe('registerCloseHandler', () => {
  it('returns immediately when __TAURI_INTERNALS__ is absent or null', async () => {
    await expect(registerCloseHandler()).resolves.toBeUndefined()

    tauriTestWindow().__TAURI_INTERNALS__ = undefined
    await expect(registerCloseHandler()).resolves.toBeUndefined()
  })

  it('destroys the window without replacing the saved session when restore is incomplete', async () => {
    let closeHandler: ((event: { preventDefault: () => void }) => Promise<void> | void) | null =
      null
    const destroy = vi.fn(async () => undefined)
    _setLoadTauriWindowApiForTests(async () => ({
      getCurrentWindow: () => ({
        onCloseRequested: async (handler) => {
          closeHandler = handler
        },
        destroy: destroy,
      }),
    }))
    let sessionWrites = 0
    overrideSessionCommands({
      set_setting: (args) => {
        if (args?.key === SESSION_STATE_KEY) sessionWrites += 1
        return null
      },
    })
    useSessionRestoreStore.setState({ hasIncompleteRestore: true })
    ensureMockTauriInternals()

    await registerCloseHandler()
    if (!closeHandler) throw new Error('Expected close handler to be registered')
    const invokeCloseHandler: (event: { preventDefault: () => void }) => Promise<void> | void =
      closeHandler
    await invokeCloseHandler({ preventDefault: vi.fn() })

    expect(sessionWrites).toBe(0)
    expect(destroy).toHaveBeenCalledOnce()
  })

  it('auto-saves the current session every 5 minutes', async () => {
    vi.useFakeTimers()

    const savedTabLabels: string[] = []
    overrideSessionCommands({
      set_setting: (args) => {
        if (args?.key === SESSION_STATE_KEY) {
          const parsed = JSON.parse(String(args.value)) as {
            connections: Array<{ tabs: Array<{ label?: string }> }>
          }
          savedTabLabels.push(parsed.connections[0].tabs[0].label ?? '')
        }
        return null
      },
    })

    seedActiveSession(SESSION_ONE_ID)
    useWorkspaceStore.getState().openQueryTab(SESSION_ONE_ID, 'Autosaved Query')

    await registerCloseHandler()
    await registerCloseHandler()

    await vi.advanceTimersByTimeAsync(SESSION_AUTOSAVE_INTERVAL_MS - 1)
    expect(savedTabLabels).toEqual([])

    await vi.advanceTimersByTimeAsync(1)
    expect(savedTabLabels).toEqual(['Autosaved Query'])

    await vi.advanceTimersByTimeAsync(SESSION_AUTOSAVE_INTERVAL_MS)
    expect(savedTabLabels).toEqual(['Autosaved Query', 'Autosaved Query'])
  })

  it('does not run the five-minute autosave while restoration is incomplete', async () => {
    vi.useFakeTimers()
    let saveCount = 0
    overrideSessionCommands({
      set_setting: (args) => {
        if (args?.key === SESSION_STATE_KEY) saveCount += 1
        return null
      },
    })
    useSessionRestoreStore.setState({ hasIncompleteRestore: true })

    await registerCloseHandler()
    await vi.advanceTimersByTimeAsync(SESSION_AUTOSAVE_INTERVAL_MS)

    expect(saveCount).toBe(0)
  })

  it('saves the current session before destroying the window on close', async () => {
    let saveCount = 0
    let closeHandler: ((event: { preventDefault: () => void }) => Promise<void> | void) | null =
      null
    const destroy = vi.fn(async () => undefined)

    _setLoadTauriWindowApiForTests(async () => ({
      getCurrentWindow: () => ({
        onCloseRequested: async (
          handler: (event: { preventDefault: () => void }) => Promise<void> | void
        ) => {
          closeHandler = handler
        },
        destroy: destroy,
      }),
    }))

    overrideSessionCommands({
      set_setting: (args) => {
        if (args?.key === SESSION_STATE_KEY) saveCount++
        return null
      },
    })

    seedActiveSession(SESSION_ONE_ID)
    useWorkspaceStore.getState().openQueryTab(SESSION_ONE_ID, 'Close Save Query')
    ensureMockTauriInternals()

    await registerCloseHandler()

    expect(closeHandler).not.toBeNull()

    const preventDefault = vi.fn()
    if (!closeHandler) {
      throw new Error('Expected close handler to be registered')
    }
    const invokeCloseHandler: (event: { preventDefault: () => void }) => Promise<void> | void =
      closeHandler
    await invokeCloseHandler({ preventDefault: preventDefault })

    expect(preventDefault).toHaveBeenCalledExactlyOnceWith()
    expect(saveCount).toBe(1)
    expect(destroy).toHaveBeenCalledExactlyOnceWith()
  })

  it('does not destroy the window when close-time session save fails', async () => {
    let closeHandler: ((event: { preventDefault: () => void }) => Promise<void> | void) | null =
      null
    const destroy = vi.fn(async () => undefined)

    _setLoadTauriWindowApiForTests(async () => ({
      getCurrentWindow: () => ({
        onCloseRequested: async (
          handler: (event: { preventDefault: () => void }) => Promise<void> | void
        ) => {
          closeHandler = handler
        },
        destroy: destroy,
      }),
    }))

    overrideSessionCommands({
      set_setting: (args) => {
        if (args?.key === SESSION_STATE_KEY) throw new Error('Disk full')
        return null
      },
    })

    seedActiveSession('session-1')
    useWorkspaceStore.getState().openQueryTab('session-1', 'Close Save Query')
    ensureMockTauriInternals()

    await registerCloseHandler()

    if (!closeHandler) {
      throw new Error('Expected close handler to be registered')
    }
    const invokeCloseHandler: (event: { preventDefault: () => void }) => Promise<void> | void =
      closeHandler

    await invokeCloseHandler({ preventDefault: vi.fn() })

    expect(destroy).not.toHaveBeenCalled()
  })

  it('persists the latest snapshot on close when an autosave is already in flight', async () => {
    vi.useFakeTimers()

    const savedStates: Array<{ connections: Array<{ tabs: Array<{ sql?: string }> }> }> = []
    let resolveFirstSave: (() => void) | null = null
    let saveCount = 0
    let closeHandler: ((event: { preventDefault: () => void }) => Promise<void> | void) | null =
      null
    const destroy = vi.fn(async () => undefined)

    _setLoadTauriWindowApiForTests(async () => ({
      getCurrentWindow: () => ({
        onCloseRequested: async (
          handler: (event: { preventDefault: () => void }) => Promise<void> | void
        ) => {
          closeHandler = handler
        },
        destroy: destroy,
      }),
    }))

    overrideSessionCommands({
      set_setting: (args) => {
        if (args?.key !== SESSION_STATE_KEY) return null
        saveCount++
        savedStates.push(
          JSON.parse(String(args.value)) as {
            connections: Array<{ tabs: Array<{ sql?: string }> }>
          }
        )
        if (saveCount === 1) {
          return new Promise((resolve) => {
            resolveFirstSave = () => resolve(null)
          })
        }
        return null
      },
    })

    seedActiveSession('session-1')

    const tabId = useWorkspaceStore.getState().openQueryTab('session-1', 'Close Save Query')
    useQueryStore.getState().setContent(tabId, 'SELECT 1')
    ensureMockTauriInternals()

    await registerCloseHandler()

    await vi.advanceTimersByTimeAsync(SESSION_AUTOSAVE_INTERVAL_MS)
    expect(saveCount).toBe(1)

    useQueryStore.getState().setContent(tabId, 'SELECT 2')

    if (!closeHandler) {
      throw new Error('Expected close handler to be registered')
    }
    const invokeCloseHandler: (event: { preventDefault: () => void }) => Promise<void> | void =
      closeHandler

    const closePromise = Promise.resolve(invokeCloseHandler({ preventDefault: vi.fn() }))
    expect(destroy).not.toHaveBeenCalled()

    if (!resolveFirstSave) {
      throw new Error('Expected first save to be pending')
    }
    const releaseFirstSave: () => void = resolveFirstSave
    releaseFirstSave()

    await closePromise

    expect(savedStates.map((state) => state.connections[0].tabs[0].sql)).toEqual([
      'SELECT 1',
      'SELECT 2',
    ])
    expect(destroy).toHaveBeenCalledExactlyOnceWith()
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

describe('useSessionRestoreStore — pre-close hooks', () => {
  it('awaits registered pre-close hooks before destroying the window', async () => {
    const calls: string[] = []
    let closeHandler: ((event: { preventDefault: () => void }) => Promise<void> | void) | null =
      null
    const destroy = vi.fn(async () => {
      calls.push('destroy')
    })

    _setLoadTauriWindowApiForTests(async () => ({
      getCurrentWindow: () => ({
        onCloseRequested: async (
          handler: (event: { preventDefault: () => void }) => Promise<void> | void
        ) => {
          closeHandler = handler
        },
        destroy: destroy,
      }),
    }))

    overrideSessionCommands({
      set_setting: (args) => {
        if (args?.key === SESSION_STATE_KEY) calls.push('save')
        return null
      },
    })

    registerPreCloseHook(async () => {
      calls.push('hook')
    })
    ensureMockTauriInternals()

    await registerCloseHandler()
    if (!closeHandler) {
      throw new Error('Expected close handler to be registered')
    }
    const invokeCloseHandler: (event: { preventDefault: () => void }) => Promise<void> | void =
      closeHandler
    await invokeCloseHandler({ preventDefault: vi.fn() })

    expect(calls).toEqual(['save', 'hook', 'destroy'])
    expect(destroy).toHaveBeenCalledExactlyOnceWith()
  })

  it('still destroys the window when a pre-close hook throws', async () => {
    let closeHandler: ((event: { preventDefault: () => void }) => Promise<void> | void) | null =
      null
    const destroy = vi.fn(async () => undefined)

    _setLoadTauriWindowApiForTests(async () => ({
      getCurrentWindow: () => ({
        onCloseRequested: async (
          handler: (event: { preventDefault: () => void }) => Promise<void> | void
        ) => {
          closeHandler = handler
        },
        destroy: destroy,
      }),
    }))

    registerPreCloseHook(async () => {
      throw new Error('hook boom')
    })
    ensureMockTauriInternals()

    await registerCloseHandler()
    if (!closeHandler) {
      throw new Error('Expected close handler to be registered')
    }
    const invokeCloseHandler: (event: { preventDefault: () => void }) => Promise<void> | void =
      closeHandler
    await invokeCloseHandler({ preventDefault: vi.fn() })

    expect(destroy).toHaveBeenCalledExactlyOnceWith()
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
