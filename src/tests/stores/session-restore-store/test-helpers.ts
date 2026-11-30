import { vi } from 'vitest'
import { DEFAULT_KEEPALIVE_INTERVAL_SECONDS } from '../../../components/connections-page/profile/connection-editor-state'
import { ipc, requestOfArgs } from '../../ipc-mock'
import { requireDefined } from '../../helpers/assertion-utils'
import {
  makeActiveConnection,
  makeSavedConnection,
  resetConnectionStore,
} from '../../helpers/connection-test-utils'
import { resetSettingsStore } from '../../helpers/settings-test-utils'
import { tauriTestWindow } from '../../helpers/tauri-window-test-utils'
import {
  _resetSessionPersistenceForTests,
  useSessionRestoreStore,
} from '../../../stores/session-restore-store'
import type { SessionState } from '../../../lib/session-restore-commands'
import { useConnectionStore, _resetListenersSetup } from '../../../stores/connection-store'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import { useQueryStore } from '../../../stores/query-store'
import { useTableDataStore } from '../../../stores/table-data-store'
import type { ActiveConnection, SavedConnection } from '../../../types/connection'
import { TEST_DATABASE } from '../../helpers/test-constants'

export type SessionCommandHandler = (args?: Record<string, unknown>) => unknown
export const SESSION_RESTORE_KEY = 'session.restore'
export const SESSION_STATE_KEY = 'session.state'
export const TABLE_TABS_IN_BOTTOM_PANEL_KEY = 'results.tableTabsInBottomPanel'
export const PROFILE_ONE_ID = 'profile-1'
export const PROFILE_TWO_ID = 'profile-2'
export const SESSION_ONE_ID = 'session-1'
export const RESTORED_SESSION_ONE_ID = 'session-profile-1'
export const SERVER_VERSION = '8.0.0'
export const SAVED_CURSOR_COLUMN = 10
const RESTORED_CURSOR_LINE = 2
const RESTORED_CURSOR_COLUMN = 5
export const RESTORED_CURSOR_POSITION = {
  lineNumber: RESTORED_CURSOR_LINE,
  column: RESTORED_CURSOR_COLUMN,
}

export function savedProfile(overrides: Partial<SavedConnection> = {}): SavedConnection {
  return makeSavedConnection({
    id: PROFILE_ONE_ID,
    name: 'Test MySQL',
    defaultDatabase: TEST_DATABASE,
    color: null,
    keepaliveIntervalSecs: DEFAULT_KEEPALIVE_INTERVAL_SECONDS,
    createdAt: '2024-01-01T00:00:00Z',
    updatedAt: '2024-01-01T00:00:00Z',
    ...overrides,
  })
}

export function activeSession(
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

export function seedActiveSession(
  sessionId = SESSION_ONE_ID,
  profileOverrides: Partial<SavedConnection> = {}
): void {
  useConnectionStore.setState({
    activeConnections: {
      [sessionId]: activeSession(sessionId, profileOverrides),
    },
  })
}

export function twoProfiles(): SavedConnection[] {
  return [
    savedProfile({ id: PROFILE_ONE_ID, name: 'Test MySQL 1', sortOrder: 0 }),
    savedProfile({ id: PROFILE_TWO_ID, name: 'Test MySQL 2', sortOrder: 1 }),
  ]
}

export const DEFAULT_SESSION_HANDLERS: Record<string, SessionCommandHandler> = {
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

export function overrideSessionCommands(
  overrides: Record<string, SessionCommandHandler> = {}
): void {
  const handlers: Record<string, SessionCommandHandler> = {
    ...DEFAULT_SESSION_HANDLERS,
    ...overrides,
  }
  for (const [commandName, handler] of Object.entries(handlers)) {
    ipc.override(commandName, (args) => handler(requestOfArgs(args)))
  }
}

export function captureSavedSession(): {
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

export function overrideSavedState(
  savedState: unknown,
  extraOverrides: Record<string, SessionCommandHandler> = {}
): void {
  overrideSessionCommands({
    get_setting: (args) => (args?.key === SESSION_STATE_KEY ? JSON.stringify(savedState) : null),
    open_connection: () => ({ sessionId: RESTORED_SESSION_ONE_ID, serverVersion: SERVER_VERSION }),
    ...extraOverrides,
  })
}

export function savedSessionState(
  connections: SessionState['connections'],
  activeConnectionIndex?: number
): SessionState {
  if (activeConnectionIndex === undefined) {
    return { version: 1, connections: connections }
  }
  return { version: 1, activeConnectionIndex: activeConnectionIndex, connections: connections }
}

export function ensureMockTauriInternals(): void {
  const targetWindow = tauriTestWindow()
  if (targetWindow.__TAURI_INTERNALS__) return
  targetWindow.__TAURI_INTERNALS__ = {}
}

export function resetRestoreTestStores(): void {
  useSessionRestoreStore.setState(useSessionRestoreStore.getInitialState(), true)
  resetConnectionStore()
  resetWorkspaceStore()
  useQueryStore.setState({ tabs: {} })
  useTableDataStore.setState({ tabs: {} })
  resetSettingsStore({ [SESSION_RESTORE_KEY]: 'true' })
  _resetListenersSetup()
  _resetSessionPersistenceForTests()
}

export function setUpSessionRestoreTest(): void {
  resetRestoreTestStores()
  overrideSessionCommands()
}

export function cleanUpSessionRestoreTest(): void {
  _resetSessionPersistenceForTests()
  vi.useRealTimers()
  delete tauriTestWindow().__TAURI_INTERNALS__
  vi.restoreAllMocks()
}
