import type { ActiveConnection, SavedConnection } from '../../types/connection'
import { useConnectionStore } from '../../stores/connection-store'
import { useSessionRestoreStore } from '../../stores/session-restore-store'
import { TEST_CONNECTION_ID } from './test-constants'
import { TEST_SAVED_CONNECTION } from './connection-fixtures'

export function makeSavedConnection(overrides: Partial<SavedConnection> = {}): SavedConnection {
  return { ...TEST_SAVED_CONNECTION, ...overrides }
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
