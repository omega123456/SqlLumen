import type { SessionState } from '../../../lib/session-restore-commands'
import { TEST_DATABASE } from '../../helpers/test-constants'

export const SAME_TABLE_SCOPED_TABS_CONNECTIONS: SessionState['connections'] = [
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
]

export const NATIVE_SESSIONS_WITH_DUPLICATES_AND_ORPHAN = [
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
]
