import type { CopyableObjects } from '../../../lib/copy-to-host-commands'

export const SAMPLE_COPYABLE_OBJECTS: CopyableObjects = {
  tables: [
    { name: 'users', estimatedRows: 10 },
    { name: 'orders', estimatedRows: 20 },
  ],
  procedures: ['refresh_totals'],
  functions: [],
  triggers: [],
  events: [],
}
