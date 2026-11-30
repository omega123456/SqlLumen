import type { CopyableObjects, CopyProgress } from '../../../../lib/copy-to-host-commands'

export const MOCK_OBJECTS: CopyableObjects = {
  tables: [
    { name: 'users', estimatedRows: 100 },
    { name: 'orders', estimatedRows: 500 },
  ],
  procedures: ['sp_recalc'],
  functions: ['fn_total'],
  triggers: ['trg_audit'],
  events: [],
}

export const MOCK_PROGRESS_COMPLETED: CopyProgress = {
  jobId: 'copy-job-1',
  status: 'completed',
  objectsTotal: 3,
  objectsDone: 3,
  currentObject: null,
  currentObjectType: null,
  rowsTotal: null,
  rowsDone: null,
  errorMessage: null,
  cancelRequested: false,
}

export const MOCK_PROGRESS_RUNNING: CopyProgress = {
  jobId: 'copy-job-1',
  status: 'running',
  objectsTotal: 3,
  objectsDone: 1,
  currentObject: 'orders',
  currentObjectType: 'table',
  rowsTotal: 500,
  rowsDone: 250,
  errorMessage: null,
  cancelRequested: false,
}
