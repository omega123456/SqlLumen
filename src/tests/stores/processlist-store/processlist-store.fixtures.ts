import type { KillResult, ProcessRow } from '../../../lib/processlist-commands'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'

export const SECOND_CONNECTION_ID = 'conn-2'

export const ACTIVE_AND_IDLE_ROWS: ProcessRow[] = [
  {
    id: 1,
    user: 'root',
    host: 'localhost',
    db: 'mydb',
    command: 'Query',
    time: 0,
    state: 'executing',
    info: 'SELECT 1',
  },
  {
    id: 2,
    user: 'root',
    host: 'localhost',
    db: 'mydb',
    command: 'Sleep',
    time: 5,
    state: 'idle',
    info: null,
  },
]

export const MIXED_KILL_RESULTS: KillResult[] = [
  { id: 1, success: true, error: null },
  { id: 2, success: false, error: 'access denied' },
]

export const PRESELECTED_STALE_IDS = [1, 2, 5]
export const FIRST_TWO_IDS = [1, 2]
export const REPLACEMENT_SELECTED_IDS = [10, 20]

export const POPULATED_CONNECTION_STATE = {
  refreshIntervalMs: 3000,
  lastErrorToastAt: 123,
  lastRefreshedAt: 999,
  fetchGeneration: 5,
}

export const INITIAL_GENERATIONS = {
  [TEST_CONNECTION_ID]: 2,
  [SECOND_CONNECTION_ID]: 5,
}

export const EXPECTED_RESET_GENERATIONS = {
  [TEST_CONNECTION_ID]: 3,
  [SECOND_CONNECTION_ID]: 5,
}
