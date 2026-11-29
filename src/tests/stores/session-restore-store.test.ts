import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { ipc, payloadOfArgs } from '../ipc-mock'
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

type SessionCommandHandler = (args?: Record<string, unknown>) => unknown

function savedProfile(overrides: Partial<SavedConnection> = {}): SavedConnection {
  return makeSavedConnection({
    id: 'profile-1',
    name: 'Test MySQL',
    defaultDatabase: 'testdb',
    color: null,
    keepaliveIntervalSecs: 60,
    createdAt: '2024-01-01T00:00:00Z',
    updatedAt: '2024-01-01T00:00:00Z',
    ...overrides,
  })
}

function activeSession(
  sessionId = 'session-1',
  profileOverrides: Partial<SavedConnection> = {},
  connectionOverrides: Partial<ActiveConnection> = {}
): ActiveConnection {
  return makeActiveConnection({
    id: sessionId,
    profile: savedProfile(profileOverrides),
    sessionDatabase: 'testdb',
    serverVersion: '8.0.0',
    ...connectionOverrides,
  })
}

function seedActiveSession(
  sessionId = 'session-1',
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
    savedProfile({ id: 'profile-1', name: 'Test MySQL 1', sortOrder: 0 }),
    savedProfile({ id: 'profile-2', name: 'Test MySQL 2', sortOrder: 1 }),
  ]
}

const DEFAULT_SESSION_HANDLERS: Record<string, SessionCommandHandler> = {
  log_frontend: () => undefined,
  get_all_settings: () => ({
    theme: 'system',
    'session.restore': 'true',
    'session.state': 'null',
  }),
  get_setting: () => null,
  set_setting: () => null,
  list_connections: () => [savedProfile()],
  list_connection_groups: () => [],
  list_open_connection_sessions: () => [],
  open_connection: (args) => ({
    sessionId: `session-${String(args?.profileId ?? args?.id ?? 'unknown')}`,
    serverVersion: '8.0.0',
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

function captureSavedSession(): { read: () => string | null } {
  let savedValue: string | null = null
  overrideSessionCommands({
    set_setting: (args) => {
      if (args?.key === 'session.state') {
        savedValue = String(args.value)
      }
      return null
    },
  })
  return { read: () => savedValue }
}

function overrideSavedState(
  savedState: unknown,
  extraOverrides: Record<string, SessionCommandHandler> = {}
): void {
  overrideSessionCommands({
    get_setting: (args) => (args?.key === 'session.state' ? JSON.stringify(savedState) : null),
    open_connection: () => ({ sessionId: 'session-profile-1', serverVersion: '8.0.0' }),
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
  resetSettingsStore({ 'session.restore': 'true' })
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
    useSettingsStore.setState({ settings: { 'session.restore': 'true' }, pendingChanges: {} })
    expect(useSessionRestoreStore.getState().isEnabled()).toBe(true)

    useSettingsStore.setState({ settings: { 'session.restore': 'false' }, pendingChanges: {} })
    expect(useSessionRestoreStore.getState().isEnabled()).toBe(false)

    useSettingsStore.setState({ settings: {}, pendingChanges: {} })
    expect(useSessionRestoreStore.getState().isEnabled()).toBe(true)
  })
})

describe('useSessionRestoreStore — saveSession', () => {
  it('serializes active connections and their tabs', async () => {
    const capture = captureSavedSession()
    seedActiveSession('session-1')

    const tabId = useWorkspaceStore.getState().openQueryTab('session-1', 'My query')
    useQueryStore.getState().setContent(tabId, 'SELECT * FROM users')
    useQueryStore.getState().setCursorPosition(tabId, { lineNumber: 1, column: 10 })

    await useSessionRestoreStore.getState().saveSession()

    const savedValue = capture.read()
    expect(savedValue).not.toBeNull()
    const parsed = JSON.parse(savedValue!)
    expect(parsed.version).toBe(1)
    expect(parsed.connections).toHaveLength(1)
    expect(parsed.connections[0].profileId).toBe('profile-1')
    expect(parsed.connections[0].tabs).toHaveLength(1)
    expect(parsed.connections[0].tabs[0].type).toBe('query-editor')
    expect(parsed.connections[0].tabs[0].sql).toBe('SELECT * FROM users')
    expect(parsed.connections[0].tabs[0].cursorLine).toBe(1)
    expect(parsed.connections[0].tabs[0].cursorColumn).toBe(10)
    expect(parsed.connections[0].tabs[0].label).toBe('My query')
  })

  it('serializes the active scoped bottom-panel table tab on query tabs', async () => {
    const capture = captureSavedSession()
    seedActiveSession('session-1')
    useSettingsStore.setState((state) => ({
      ...state,
      settings: {
        ...state.settings,
        'results.tableTabsInBottomPanel': 'true',
      },
    }))

    const queryTabId = useWorkspaceStore.getState().openQueryTab('session-1', 'My query')
    useWorkspaceStore.getState().openTab({
      type: 'table-data',
      label: 'users',
      connectionId: 'session-1',
      databaseName: 'testdb',
      objectName: 'users',
      objectType: 'table',
    })

    await useSessionRestoreStore.getState().saveSession()

    const parsed = JSON.parse(capture.read()!)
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
    seedActiveSession('session-1')

    useWorkspaceStore.getState().openQueryTab('session-1', 'Query 1')
    useWorkspaceStore.getState().openTab({
      type: 'table-designer',
      label: 'users',
      connectionId: 'session-1',
      mode: 'alter',
      databaseName: 'testdb',
      objectName: 'users',
    })

    await useSessionRestoreStore.getState().saveSession()

    const parsed = JSON.parse(capture.read()!)
    expect(parsed.connections[0].tabs).toHaveLength(1)
    expect(parsed.connections[0].tabs[0].type).toBe('query-editor')
  })

  it('does nothing when session restore is disabled', async () => {
    useSettingsStore.setState({
      settings: { 'session.restore': 'false' },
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
    seedActiveSession('session-1', { name: 'Test' })

    useWorkspaceStore.getState().openTab({
      type: 'table-data',
      label: 'testdb.users',
      connectionId: 'session-1',
      databaseName: 'testdb',
      objectName: 'users',
      objectType: 'view',
      parentQueryTabId: 'query-tab-1',
    })

    await useSessionRestoreStore.getState().saveSession()

    const parsed = JSON.parse(capture.read()!)
    expect(parsed.connections[0].tabs).toHaveLength(1)
    expect(parsed.connections[0].tabs[0].type).toBe('table-data')
    expect(parsed.connections[0].tabs[0].databaseName).toBe('testdb')
    expect(parsed.connections[0].tabs[0].tableName).toBe('users')
    expect(parsed.connections[0].tabs[0].parentQueryTabId).toBe('query-tab-1')
    expect(parsed.connections[0].tabs[0].objectType).toBe('view')
  })

  it('serializes history tabs', async () => {
    const capture = captureSavedSession()
    seedActiveSession('session-1', { name: 'Test' })

    useWorkspaceStore.getState().openHistoryTab('session-1')

    await useSessionRestoreStore.getState().saveSession()

    const parsed = JSON.parse(capture.read()!)
    expect(parsed.connections[0].tabs).toHaveLength(1)
    expect(parsed.connections[0].tabs[0].type).toBe('history')
  })

  it('preserves renamed query labels and workspace order in saved session state', async () => {
    const capture = captureSavedSession()
    seedActiveSession('session-1', { name: 'Test' })

    const q1 = useWorkspaceStore.getState().openQueryTab('session-1', 'Q1')
    const q2 = useWorkspaceStore.getState().openQueryTab('session-1', 'Q2')
    useWorkspaceStore.getState().renameQueryTab('session-1', q2, 'Renamed Q2')
    useWorkspaceStore.getState().reorderWorkspaceTab('session-1', q2, 0)
    useWorkspaceStore.getState().setActiveTab('session-1', q1)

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

    const workspaceTabs = useWorkspaceStore.getState().tabsByConnection['session-profile-1'] ?? []
    expect(workspaceTabs.length).toBeGreaterThanOrEqual(1)
    const queryTab = workspaceTabs.find((tab) => tab.type === 'query-editor')
    expect(queryTab).toBeDefined()

    const queryState = useQueryStore.getState().tabs[queryTab!.id]
    expect(queryState).toBeDefined()
    expect(queryState.content).toBe('SELECT * FROM users')
    expect(queryState.cursorPosition).toEqual({ lineNumber: 2, column: 5 })

    const processlistTab = workspaceTabs.find((tab) => tab.type === 'processlist')
    expect(processlistTab).toBeDefined()
    expect(processlistTab!.label).toBe('Process list')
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
      settings: { 'session.restore': 'false' },
      pendingChanges: {},
    })

    await useSessionRestoreStore.getState().restoreSession()
    expect(useSessionRestoreStore.getState().isRestoring).toBe(false)

    const connStore = useConnectionStore.getState()
    expect(Object.keys(connStore.activeConnections)).toHaveLength(0)
  })

  it('does nothing when no saved state exists', async () => {
    overrideSessionCommands({
      get_setting: () => null,
      list_connections: () => [],
    })

    await useSessionRestoreStore.getState().restoreSession()
    expect(useSessionRestoreStore.getState().isRestoring).toBe(false)
    expect(Object.keys(useConnectionStore.getState().activeConnections)).toHaveLength(0)
  })

  it('shows error toast when connection fails but does not crash', async () => {
    const savedState = savedSessionState([
      {
        profileId: 'nonexistent-profile',
        activeTabIndex: 0,
        tabs: [{ type: 'query-editor', tabId: 'tab-1', sql: 'SELECT 1' }],
      },
    ])

    overrideSavedState(savedState, {
      list_connections: () => [],
    })

    await useSessionRestoreStore.getState().restoreSession()

    expect(useSessionRestoreStore.getState().isRestoring).toBe(false)
    expect(Object.keys(useConnectionStore.getState().activeConnections)).toHaveLength(0)
  })

  it('handles connection failure with error toast gracefully', async () => {
    const savedState = savedSessionState([
      {
        profileId: 'profile-1',
        activeTabIndex: 0,
        tabs: [{ type: 'query-editor', tabId: 'tab-1', sql: 'SELECT 1' }],
      },
    ])

    overrideSavedState(savedState, {
      open_connection: () => {
        throw new Error('Connection refused')
      },
    })

    await useSessionRestoreStore.getState().restoreSession()

    expect(useSessionRestoreStore.getState().isRestoring).toBe(false)
    expect(Object.keys(useConnectionStore.getState().activeConnections)).toHaveLength(0)
  })

  it('does not open duplicate connections when called twice concurrently (StrictMode guard)', async () => {
    let openConnectionCount = 0

    const savedState = savedSessionState([
      {
        profileId: 'profile-1',
        activeTabIndex: 0,
        tabs: [{ type: 'query-editor', tabId: 'old-tab-1', sql: 'SELECT 1', label: 'Tab 1' }],
      },
    ])

    overrideSavedState(savedState, {
      open_connection: () => {
        openConnectionCount++
        return { sessionId: `session-profile-1-${openConnectionCount}`, serverVersion: '8.0.0' }
      },
    })

    const first = useSessionRestoreStore.getState().restoreSession()
    const second = useSessionRestoreStore.getState().restoreSession()
    await Promise.all([first, second])

    expect(openConnectionCount).toBe(1)

    const activeIds = Object.keys(useConnectionStore.getState().activeConnections)
    expect(activeIds).toHaveLength(1)
  })

  it('tracks activeTabIndex correctly when restoring multiple tabs', async () => {
    const savedState = savedSessionState([
      {
        profileId: 'profile-1',
        activeTabIndex: 1,
        tabs: [
          { type: 'query-editor', tabId: 'old-tab-1', sql: 'SELECT 1', label: 'Tab 1' },
          { type: 'query-editor', tabId: 'old-tab-2', sql: 'SELECT 2', label: 'Tab 2' },
        ],
      },
    ])

    overrideSavedState(savedState)

    await useSessionRestoreStore.getState().restoreSession()

    const workspaceTabs = useWorkspaceStore.getState().tabsByConnection['session-profile-1'] ?? []
    const queryTabs = workspaceTabs.filter((tab) => tab.type === 'query-editor')
    expect(queryTabs).toHaveLength(2)
    const activeTabId =
      useWorkspaceStore.getState().activeTabByConnection['session-profile-1'] ?? null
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
              databaseName: 'testdb',
              tableName: 'users',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection['session-profile-1'] ?? []
    const tableDataTab = tabs.find((tab) => tab.type === 'table-data')
    expect(tableDataTab).toBeDefined()
    expect(tableDataTab!.databaseName).toBe('testdb')
    expect(tableDataTab!.objectName).toBe('users')
    expect(tableDataTab!.objectType).toBe('table')
  })

  it('restores scoped table-data tabs under their restored parent query tab', async () => {
    resetSettingsStore(settingsWith({ 'results.tableTabsInBottomPanel': 'true' }))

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
              databaseName: 'testdb',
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
    const queryTab = tabs.find((tab) => tab.type === 'query-editor')
    const tableTab = tabs.find((tab) => tab.type === 'table-data')

    expect(queryTab).toBeDefined()
    expect(tableTab).toMatchObject({
      type: 'table-data',
      parentQueryTabId: queryTab?.id,
      objectType: 'view',
    })
    expect(useWorkspaceStore.getState().activeTabByConnection['session-profile-1']).toBe(
      queryTab?.id
    )
    expect(useQueryStore.getState().getTabState(queryTab!.id).activeBottomPanelItem).toEqual({
      type: 'table-data',
      tabId: tableTab?.id,
    })
  })

  it('restores same-table scoped tabs independently under different query tabs', async () => {
    resetSettingsStore(settingsWith({ 'results.tableTabsInBottomPanel': 'true' }))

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
              databaseName: 'testdb',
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
              databaseName: 'testdb',
              tableName: 'users',
              parentQueryTabId: 'old-query-2',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection['session-profile-1'] ?? []
    const queryTabs = tabs.filter((tab) => tab.type === 'query-editor')
    const tableTabs = tabs.filter((tab) => tab.type === 'table-data')

    expect(queryTabs).toHaveLength(2)
    expect(tableTabs).toHaveLength(2)
    expect(new Set(tableTabs.map((tab) => tab.parentQueryTabId))).toEqual(
      new Set(queryTabs.map((tab) => tab.id))
    )

    for (const queryTab of queryTabs) {
      const scopedChild = tableTabs.find((tab) => tab.parentQueryTabId === queryTab.id)
      expect(scopedChild).toBeDefined()
      expect(scopedChild).toMatchObject({
        type: 'table-data',
        databaseName: 'testdb',
        objectName: 'users',
      })
      expect(useQueryStore.getState().getTabState(queryTab.id).activeBottomPanelItem).toEqual({
        type: 'table-data',
        tabId: scopedChild?.id,
      })
    }
  })

  it('restores scoped table-data tabs as standalone when bottom-panel tabs are disabled', async () => {
    resetSettingsStore(settingsWith({ 'results.tableTabsInBottomPanel': 'false' }))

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
              databaseName: 'testdb',
              tableName: 'users',
              parentQueryTabId: 'old-query-1',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection['session-profile-1'] ?? []
    const queryTab = tabs.find((tab) => tab.type === 'query-editor')
    const tableTab = tabs.find((tab) => tab.type === 'table-data')

    expect(queryTab).toBeDefined()
    expect(tableTab).toMatchObject({
      type: 'table-data',
      parentQueryTabId: undefined,
    })
    expect(useWorkspaceStore.getState().activeTabByConnection['session-profile-1']).toBe(
      tableTab?.id
    )
    expect(useQueryStore.getState().getTabState(queryTab!.id).activeBottomPanelItem).toEqual({
      type: 'result',
    })
  })

  it('deduplicates restored standalone and flattened scoped table-data tabs when bottom-panel tabs are disabled', async () => {
    resetSettingsStore(settingsWith({ 'results.tableTabsInBottomPanel': 'false' }))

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
              databaseName: 'testdb',
              tableName: 'users',
            },
            {
              type: 'table-data',
              tabId: 'old-table-scoped',
              databaseName: 'testdb',
              tableName: 'users',
              parentQueryTabId: 'old-query-1',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection['session-profile-1'] ?? []
    const tableTabs = tabs.filter((tab) => tab.type === 'table-data')

    expect(tableTabs).toHaveLength(1)
    expect(tableTabs[0]).toMatchObject({
      type: 'table-data',
      parentQueryTabId: undefined,
      databaseName: 'testdb',
      objectName: 'users',
    })
    expect(useWorkspaceStore.getState().activeTabByConnection['session-profile-1']).toBe(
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
              databaseName: 'testdb',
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
              databaseName: 'testdb',
              objectName: 'orders',
              objectType: 'table',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection['session-profile-1'] ?? []
    const schemaTab = tabs.find((tab) => tab.type === 'schema-info')
    expect(schemaTab).toBeDefined()
    expect(schemaTab!.databaseName).toBe('testdb')
    expect(schemaTab!.objectName).toBe('orders')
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
              databaseName: 'testdb',
              tableName: 'products',
            },
            {
              type: 'schema-info',
              tabId: 'old-si-1',
              databaseName: 'testdb',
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

    const tabs = useWorkspaceStore.getState().tabsByConnection['session-profile-1'] ?? []
    const queryTabs = tabs.filter((tab) => tab.type === 'query-editor')
    const tableDataTabs = tabs.filter((tab) => tab.type === 'table-data')
    const schemaInfoTabs = tabs.filter((tab) => tab.type === 'schema-info')
    const historyTabs = tabs.filter((tab) => tab.type === 'history')
    expect(queryTabs).toHaveLength(1)
    expect(tableDataTabs).toHaveLength(1)
    expect(schemaInfoTabs).toHaveLength(1)
    expect(historyTabs).toHaveLength(1)

    const activeTabId =
      useWorkspaceStore.getState().activeTabByConnection['session-profile-1'] ?? null
    expect(activeTabId).toBe(tableDataTabs[0].id)
  })

  it('restores renamed query labels and restored tab order', async () => {
    overrideSavedState(
      savedSessionState([
        {
          profileId: 'profile-1',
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

    const tabs = useWorkspaceStore.getState().tabsByConnection['session-profile-1'] ?? []
    const queryTabs = tabs.filter((tab) => tab.type === 'query-editor')
    expect(queryTabs).toHaveLength(2)
    expect(queryTabs[0].label).toBe('Renamed Q2')
    expect(queryTabs[1].label).toBe('Q1')
    const activeTabId = useWorkspaceStore.getState().activeTabByConnection['session-profile-1']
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
        tabs: [{ type: 'query-editor', tabId: 'tab-1', sql: 'SELECT 1', label: 'Q' }],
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
          sessionDatabase: 'testdb',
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
        if (args?.key === 'session.state') savedSessionWrites += 1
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
                sessionDatabase: 'testdb',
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
        if (args?.key === 'session.state') sessionWrites += 1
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

    let saveCount = 0
    overrideSessionCommands({
      set_setting: (args) => {
        if (args?.key === 'session.state') saveCount++
        return null
      },
    })

    seedActiveSession('session-1')
    useWorkspaceStore.getState().openQueryTab('session-1', 'Autosaved Query')

    await registerCloseHandler()
    await registerCloseHandler()

    await vi.advanceTimersByTimeAsync(SESSION_AUTOSAVE_INTERVAL_MS - 1)
    expect(saveCount).toBe(0)

    await vi.advanceTimersByTimeAsync(1)
    expect(saveCount).toBe(1)

    await vi.advanceTimersByTimeAsync(SESSION_AUTOSAVE_INTERVAL_MS)
    expect(saveCount).toBe(2)
  })

  it('does not run the five-minute autosave while restoration is incomplete', async () => {
    vi.useFakeTimers()
    let saveCount = 0
    overrideSessionCommands({
      set_setting: (args) => {
        if (args?.key === 'session.state') saveCount += 1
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
        if (args?.key === 'session.state') saveCount++
        return null
      },
    })

    seedActiveSession('session-1')
    useWorkspaceStore.getState().openQueryTab('session-1', 'Close Save Query')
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

    expect(preventDefault).toHaveBeenCalledTimes(1)
    expect(saveCount).toBe(1)
    expect(destroy).toHaveBeenCalledTimes(1)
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
        if (args?.key === 'session.state') throw new Error('Disk full')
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
        if (args?.key !== 'session.state') return null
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

    expect(saveCount).toBe(2)
    expect(savedStates[0].connections[0].tabs[0].sql).toBe('SELECT 1')
    expect(savedStates[1].connections[0].tabs[0].sql).toBe('SELECT 2')
    expect(destroy).toHaveBeenCalledTimes(1)
  })
})

describe('useSessionRestoreStore — saveSession with schema-info tabs', () => {
  it('serializes schema-info tabs correctly', async () => {
    const capture = captureSavedSession()
    seedActiveSession('session-1', { name: 'Test' })

    useWorkspaceStore.getState().openTab({
      type: 'schema-info',
      label: 'testdb.users',
      connectionId: 'session-1',
      databaseName: 'testdb',
      objectName: 'users',
      objectType: 'table',
    })

    await useSessionRestoreStore.getState().saveSession()

    const parsed = JSON.parse(capture.read()!)
    expect(parsed.connections[0].tabs).toHaveLength(1)
    expect(parsed.connections[0].tabs[0].type).toBe('schema-info')
    expect(parsed.connections[0].tabs[0].databaseName).toBe('testdb')
    expect(parsed.connections[0].tabs[0].objectName).toBe('users')
    expect(parsed.connections[0].tabs[0].objectType).toBe('table')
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
        if (args?.key === 'session.state') calls.push('save')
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
    expect(destroy).toHaveBeenCalledTimes(1)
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

    expect(destroy).toHaveBeenCalledTimes(1)
  })
})

describe('useSessionRestoreStore — runtime stack recency', () => {
  it('does not seed stack recency from restore order', async () => {
    resetSettingsStore(
      settingsWith({
        'session.restore': 'true',
        'results.tableTabsInBottomPanel': 'false',
      })
    )

    const state = savedSessionState(
      [
        {
          profileId: 'profile-1',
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
        'session.restore': 'true',
        'results.tableTabsInBottomPanel': 'false',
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
          profileId: 'profile-1',
          activeTabIndex: 0,
          tabs: [{ type: 'query-editor', tabId: 'saved-query-1', sql: 'SELECT 1', label: 'Q1' }],
        },
      ],
      0
    )

    await useSessionRestoreStore.getState().restoreFromState(state)

    expect(useWorkspaceStore.getState().stackRecencyByConnection).toEqual({})
    expect(useSessionRestoreStore.getState().restoreError).toBe('load failed')
    expect(fetchSavedConnections).toHaveBeenCalledTimes(1)
    expect(resetStackRecencySpy).toHaveBeenCalledTimes(2)
  })
})
