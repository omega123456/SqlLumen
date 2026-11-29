import type { SnapshotSummary } from '../../../lib/session-snapshot-commands'

export interface PeriodicBoundaryScenario {
  frequency: 'daily' | 'weekly'
  marker: Date
  now: Date
}

export const PROD_PROFILE_ID = 'p-prod'
export const STAGING_PROFILE_ID = 'p-staging'
export const PROD_SESSION_ID = 'sess-prod'
export const STAGING_SESSION_ID = 'sess-staging'
export const RECOVERED_PROD_SESSION_ID = 'sess-prod-recovered'

export const MANUAL_SNAPSHOT_LIST: SnapshotSummary[] = [
  {
    id: 1,
    createdAt: '2026-06-05T10:00:00Z',
    triggerType: 'manual',
    connectionCount: 2,
    tabCount: 3,
    connections: [],
  },
]

export const EXPECTED_MANUAL_SNAPSHOT_METADATA = {
  triggerType: 'manual',
  connectionCount: 2,
  tabCount: 3,
  keep: 20,
}

export const EXPECTED_MANUAL_SNAPSHOT_SUMMARY = [
  { name: 'ProdDB', tabCount: 2 },
  { name: 'Staging', tabCount: 1 },
]

export const RESTORE_SNAPSHOT_STATE = {
  version: 1,
  connections: [{ profileId: PROD_PROFILE_ID, activeTabIndex: 0, tabs: [] }],
}

export const RESTORE_SNAPSHOT_STATE_JSON = JSON.stringify(RESTORE_SNAPSHOT_STATE)

export const LOCAL_CALENDAR_SCENARIOS: Record<string, PeriodicBoundaryScenario> = {
  dailyCrossesMidnight: {
    frequency: 'daily',
    marker: new Date(2026, 5, 5, 23, 59, 0),
    now: new Date(2026, 5, 6, 0, 1, 0),
  },
  dailySameDay: {
    frequency: 'daily',
    marker: new Date(2026, 5, 6, 0, 1, 0),
    now: new Date(2026, 5, 6, 23, 59, 0),
  },
  weeklyCrossesMonday: {
    frequency: 'weekly',
    marker: new Date(2026, 5, 7, 23, 0, 0),
    now: new Date(2026, 5, 8, 1, 0, 0),
  },
  weeklyMondayToSunday: {
    frequency: 'weekly',
    marker: new Date(2026, 5, 8, 1, 0, 0),
    now: new Date(2026, 5, 14, 23, 0, 0),
  },
}
