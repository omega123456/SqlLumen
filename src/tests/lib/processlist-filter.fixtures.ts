import type { ProcessRow } from '../../lib/processlist-commands'

export const PROCESS_ROWS: ProcessRow[] = [
  {
    id: 1,
    user: 'root',
    host: 'localhost',
    db: 'test',
    command: 'Query',
    time: 0,
    state: 'executing',
    info: 'SELECT 1',
  },
  {
    id: 2,
    user: 'root',
    host: 'localhost',
    db: 'test',
    command: 'Sleep',
    time: 30,
    state: 'Idle',
    info: 'SELECT SLEEP(30)',
  },
  {
    id: 3,
    user: 'root',
    host: 'localhost',
    db: 'test',
    command: 'Sleep',
    time: 10,
    state: 'executing',
    info: null,
  },
]
