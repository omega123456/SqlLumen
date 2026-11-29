import type { ActiveConnection, SavedConnection } from '../../types/connection'
import { useConnectionStore } from '../../stores/connection-store'
import { useSessionRestoreStore } from '../../stores/session-restore-store'
import { TEST_CONNECTION_ID } from './test-constants'

export function makeSavedConnection(overrides: Partial<SavedConnection> = {}): SavedConnection {
  return {
    id: TEST_CONNECTION_ID,
    name: 'Test DB',
    host: '127.0.0.1',
    port: 3306,
    username: 'root',
    hasPassword: true,
    defaultDatabase: null,
    sslMode: 'disabled',
    lastConnectedAt: null,
    sslCaPath: null,
    sslCertPath: null,
    sslKeyPath: null,
    color: '#3b82f6',
    groupId: null,
    readOnly: false,
    sortOrder: 0,
    connectTimeoutSecs: 10,
    keepaliveIntervalSecs: 30,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
    ...overrides,
  }
}

export function makeActiveConnection(overrides: Partial<ActiveConnection> = {}): ActiveConnection {
  return {
    id: TEST_CONNECTION_ID,
    profile: makeSavedConnection(),
    status: 'connected',
    serverVersion: '8.0.35',
    ...overrides,
  }
}

export function resetConnectionStore(): void {
  useConnectionStore.setState(useConnectionStore.getInitialState(), true)
}

export function markSessionRestoreSettled(): void {
  useSessionRestoreStore.setState({ isRestoring: false, hasRestoreSettled: true })
}
