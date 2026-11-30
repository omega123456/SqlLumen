export const ATTACHED_USER_BY_ID_CONTEXT = {
  sql: 'SELECT * FROM users WHERE id = 1',
  range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 34 },
}

export const ATTACHED_SELECT_ONE_CONTEXT = {
  sql: 'SELECT 1',
  range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 8 },
}

export const BUILDING_FIVE_TABLE_INDEX_STATUS = {
  status: 'building' as const,
  tablesDone: 0,
  tablesTotal: 5,
  lastBuildTimestamp: 0,
}

export const READY_FIVE_TABLE_INDEX_STATUS = {
  status: 'ready' as const,
  tablesDone: 5,
  tablesTotal: 5,
}
