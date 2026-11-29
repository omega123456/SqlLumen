import { TEST_CONNECTION_ID } from '../helpers/test-constants'

export const IDLE_REEMBED_STATUS = {
  status: 'idle' as const,
  done: 0,
  total: 0,
}

export const GLOBAL_RUNNING_STATUS = {
  status: 'running' as const,
  done: 3,
  total: 10,
}

export const GROUP_ONE_RUNNING_STATUS = {
  status: 'running' as const,
  done: 5,
  total: 10,
}

export const REDUCER_RUNNING_STATUS = {
  status: 'running' as const,
  done: 1,
  total: 4,
}

export const GLOBAL_PROGRESS_EVENT = {
  ownerKey: 'global',
  phase: 'embedding' as const,
  done: 1,
  total: 5,
}

export const EXPECTED_GLOBAL_PROGRESS_STATUS = {
  status: 'running' as const,
  done: 1,
  total: 5,
}

export const GROUP_TWO_PROGRESS_EVENT = {
  ownerKey: 'group_g2',
  phase: 'embedding' as const,
  done: 3,
  total: 7,
}

export const EXPECTED_GROUP_TWO_STATUS = {
  status: 'running' as const,
  done: 3,
  total: 7,
}

export const CONNECTION_PROGRESS_EVENT = {
  ownerKey: TEST_CONNECTION_ID,
  phase: 'embedding' as const,
  done: 2,
  total: 5,
}

export const EXPECTED_CONNECTION_PROGRESS_STATUS = {
  status: 'running' as const,
  done: 2,
  total: 5,
}

export const CONNECTION_ERROR_EVENT = {
  ownerKey: TEST_CONNECTION_ID,
  phase: 'error' as const,
  done: 0,
  total: 0,
  error: 'test error',
}

export const CONNECTION_COMPLETE_EMBEDDING_EVENT = {
  ownerKey: TEST_CONNECTION_ID,
  phase: 'embedding' as const,
  done: 5,
  total: 5,
}

export const CONNECTION_DONE_EVENT = {
  ownerKey: TEST_CONNECTION_ID,
  phase: 'done' as const,
  done: 5,
  total: 5,
}

export const CONNECTION_RESTARTED_EVENT = {
  ownerKey: TEST_CONNECTION_ID,
  phase: 'embedding' as const,
  done: 1,
  total: 10,
}

export const EXPECTED_CONNECTION_RESTARTED_STATUS = {
  status: 'running' as const,
  done: 1,
  total: 10,
}
