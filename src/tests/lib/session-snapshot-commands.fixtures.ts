import type { CreateSnapshotArgs, SnapshotSummary } from '../../lib/session-snapshot-commands'

export const MANUAL_SNAPSHOT_ARGS: CreateSnapshotArgs = {
  triggerType: 'manual',
  connectionCount: 2,
  tabCount: 5,
  summaryJson: '[{"name":"ProdDB","tabCount":3}]',
  stateJson: '{"version":1,"connections":[]}',
  keep: 10,
}

export const SAMPLE_SNAPSHOT_SUMMARIES: SnapshotSummary[] = [
  {
    id: 2,
    createdAt: '2026-06-05T14:32:00.000Z',
    triggerType: 'daily',
    connectionCount: 1,
    tabCount: 3,
    connections: [{ name: 'ProdDB', tabCount: 3 }],
  },
]
