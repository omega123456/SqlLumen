import { TEST_DATABASE } from '../../helpers/test-constants'

export const MOCK_PROCESS_LIST_ROWS = [
  {
    id: 1,
    user: 'root',
    host: 'localhost',
    db: TEST_DATABASE,
    command: 'Query',
    time: 5,
    state: 'executing',
    info: 'SELECT 1',
  },
  {
    id: 2,
    user: 'app',
    host: '10.0.0.1',
    db: null,
    command: 'Sleep',
    time: 100,
    state: '',
    info: null,
  },
]

export const REFRESH_INTERVALS_MS = {
  oneSecond: 1000,
  twoSeconds: 2000,
  oneMinute: 60_000,
}
