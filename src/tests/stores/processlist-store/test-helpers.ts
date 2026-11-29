import { useProcessListStore } from '../../../stores/processlist-store'
import { useHistoryStore } from '../../../stores/history-store'
import { useToastStore, _resetToastTimeoutsForTests } from '../../../stores/toast-store'
import type { ProcessRow } from '../../../lib/processlist-commands'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'

export const CONN = TEST_CONNECTION_ID
export const SESSION = 'session-1'
export const GET_PROCESSLIST_COMMAND = 'get_processlist'
export const SAMPLE_ROW_COUNT = 3
export const RESET_ROW_COUNT = 2
export const TOGGLE_PROCESS_ID = 5
export const CUSTOM_REFRESH_INTERVAL_MS = 10_000
export const INITIAL_GENERATION = 3
export const INCREMENTED_GENERATION = 4

export function makeRows(count: number): ProcessRow[] {
  return Array.from({ length: count }, (_, rowIndex) => ({
    id: rowIndex + 1,
    user: 'root',
    host: 'localhost',
    db: 'mydb',
    command: 'Query',
    time: rowIndex,
    state: 'executing',
    info: `SELECT ${rowIndex}`,
  }))
}

export function resetStore() {
  useProcessListStore.setState(useProcessListStore.getInitialState(), true)
  useToastStore.setState({ toasts: [] })
  useHistoryStore.getState().reset()
  _resetToastTimeoutsForTests()
}
