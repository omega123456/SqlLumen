import type { SavedConnection } from '../../types/connection'
import { TEST_CONNECTION_ID } from './test-constants'

export const TEST_SAVED_CONNECTION: SavedConnection = {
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
}
