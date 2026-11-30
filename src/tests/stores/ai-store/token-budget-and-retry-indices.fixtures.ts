import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { LARGE_DDL_LENGTH } from './store.fixtures'

export const LARGE_DDL_TEXT = 'X'.repeat(LARGE_DDL_LENGTH)

export const CUMULATIVE_BUDGET_CHUNKS = {
  turnOne: [
    {
      chunkId: 1,
      chunkKey: 'db.a:table',
      dbName: 'db',
      tableName: 'a',
      chunkType: 'table',
      ddlText: LARGE_DDL_TEXT,
      refDbName: null,
      refTableName: null,
      score: 0.9,
    },
  ],
  turnTwo: [
    {
      chunkId: 2,
      chunkKey: 'db.b:table',
      dbName: 'db',
      tableName: 'b',
      chunkType: 'table',
      ddlText: LARGE_DDL_TEXT,
      refDbName: null,
      refTableName: null,
      score: 0.85,
    },
  ],
  turnThree: [
    {
      chunkId: 3,
      chunkKey: 'db.c:table',
      dbName: 'db',
      tableName: 'c',
      chunkType: 'table',
      ddlText: LARGE_DDL_TEXT,
      refDbName: null,
      refTableName: null,
      score: 0.8,
    },
  ],
}

export const CLEAR_CONVERSATION_MEMORIES = [
  {
    id: 1,
    connectionId: TEST_CONNECTION_ID,
    content: 'A memory',
    createdAt: 1000,
    source: 'manual',
  },
]

export const RETRY_TURN_ONE_RETRIEVAL = {
  memories: [
    {
      id: 1,
      connectionId: TEST_CONNECTION_ID,
      content: 'Memory turn 1',
      createdAt: 1000,
      source: 'manual',
    },
  ],
  chunks: [
    {
      chunkId: 1,
      chunkKey: 'db.t1:table',
      dbName: 'db',
      tableName: 't1',
      chunkType: 'table',
      ddlText: 'CREATE TABLE t1 (id INT);',
      refDbName: null,
      refTableName: null,
      score: 0.9,
    },
  ],
}

export const RETRY_TURN_TWO_RETRIEVAL = {
  memories: [
    {
      id: 2,
      connectionId: TEST_CONNECTION_ID,
      content: 'Memory turn 2',
      createdAt: 2000,
      source: 'manual',
    },
  ],
  chunks: [
    {
      chunkId: 2,
      chunkKey: 'db.t2:table',
      dbName: 'db',
      tableName: 't2',
      chunkType: 'table',
      ddlText: 'CREATE TABLE t2 (id INT);',
      refDbName: null,
      refTableName: null,
      score: 0.85,
    },
  ],
}
