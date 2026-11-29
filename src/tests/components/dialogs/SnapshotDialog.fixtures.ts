import type { SnapshotSummary } from '../../../lib/session-snapshot-commands'

export const MANUAL_SNAPSHOT_ID = 2
export const ON_CLOSE_SNAPSHOT_ID = 1

export const SNAPSHOT_FIXTURES: SnapshotSummary[] = [
  {
    id: MANUAL_SNAPSHOT_ID,
    createdAt: new Date(2026, 5, 5, 14, 32, 0).toISOString(),
    triggerType: 'manual',
    connectionCount: 3,
    tabCount: 7,
    connections: [
      { name: 'ProdDB', tabCount: 4 },
      { name: 'Staging', tabCount: 2 },
      { name: 'Analytics', tabCount: 1 },
    ],
  },
  {
    id: ON_CLOSE_SNAPSHOT_ID,
    createdAt: new Date(2026, 5, 4, 18, 11, 0).toISOString(),
    triggerType: 'onClose',
    connectionCount: 1,
    tabCount: 2,
    connections: [{ name: 'ProdDB', tabCount: 2 }],
  },
]
