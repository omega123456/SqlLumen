import { MEDIUM_DDL_LENGTH } from './store.fixtures'

export const BUDGET_DDL_TEXT = 'X'.repeat(MEDIUM_DDL_LENGTH)

export const BUDGET_SEMANTIC_CHUNKS = [
  {
    chunkId: 1,
    chunkKey: 'db.a:table',
    dbName: 'db',
    tableName: 'a',
    chunkType: 'table',
    ddlText: BUDGET_DDL_TEXT,
    refDbName: null,
    refTableName: null,
    score: 0.9,
  },
  {
    chunkId: 2,
    chunkKey: 'db.b:table',
    dbName: 'db',
    tableName: 'b',
    chunkType: 'table',
    ddlText: BUDGET_DDL_TEXT,
    refDbName: null,
    refTableName: null,
    score: 0.8,
  },
]
