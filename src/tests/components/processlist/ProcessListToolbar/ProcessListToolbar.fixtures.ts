import type { ProcessRow } from '../../../../lib/processlist-commands'

export const PRIMARY_PROCESS_ID = 10
export const SECONDARY_PROCESS_ID = 11
export const DEFAULT_TOOLBAR_REFRESH_INTERVAL_MS = 5000

export const PRIMARY_PROCESS_ROW: ProcessRow = {
  id: PRIMARY_PROCESS_ID,
  user: 'root',
  host: 'localhost',
  db: 'test',
  command: 'Query',
  time: 5,
  state: 'running',
  info: 'SELECT 1',
}

export const ACTIVE_AND_IDLE_PROCESS_ROWS: ProcessRow[] = [
  PRIMARY_PROCESS_ROW,
  {
    id: SECONDARY_PROCESS_ID,
    user: 'app',
    host: 'localhost',
    db: 'test',
    command: 'Sleep',
    time: 25,
    state: 'idle',
    info: 'SELECT SLEEP(25)',
  },
]

export const TWO_ACTIVE_PROCESS_ROWS: ProcessRow[] = [
  PRIMARY_PROCESS_ROW,
  {
    id: SECONDARY_PROCESS_ID,
    user: 'app',
    host: 'localhost',
    db: 'test',
    command: 'Query',
    time: 1,
    state: 'running',
    info: 'SELECT 2',
  },
]
