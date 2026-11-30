import type { CopyableObjects, CopyProgress } from '../../lib/copy-to-host-commands'

export const SAMPLE_COPYABLE_OBJECTS: CopyableObjects = {
  tables: [
    { name: 'users', estimatedRows: 100 },
    { name: 'orders', estimatedRows: 500 },
  ],
  procedures: ['sp_recalc', 'sp_purge'],
  functions: ['fn_total'],
  triggers: ['trg_audit'],
  events: ['ev_nightly'],
}

export const RUNNING_COPY_PROGRESS: CopyProgress = {
  jobId: 'copy-job-1',
  status: 'running',
  objectsTotal: 12,
  objectsDone: 3,
  currentObject: 'orders',
  currentObjectType: 'table',
  rowsTotal: 50000,
  rowsDone: 15420,
  errorMessage: null,
  cancelRequested: false,
}
