import type { ProcessRow } from '../../../lib/processlist-commands'

export const ACTIVE_PROCESS_ID = 2

export const SAMPLE_PROCESS_ROWS: ProcessRow[] = [
  {
    id: ACTIVE_PROCESS_ID,
    user: 'bob',
    host: 'h2',
    db: 'app',
    command: 'Query',
    time: 4,
    state: 'run',
    info: 'SELECT 2',
  },
  {
    id: 1,
    user: 'ada',
    host: 'h1',
    db: null,
    command: 'Sleep',
    time: 9,
    state: null,
    info: '',
  },
]

export const REFRESHED_PROCESS_ROWS: ProcessRow[] = [
  { ...SAMPLE_PROCESS_ROWS[1], time: 10 },
  { ...SAMPLE_PROCESS_ROWS[0], time: 5 },
]

export const GRID_HOST_RECT = { left: 100, top: 200, width: 800, height: 300 }
