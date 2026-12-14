import type { AttachedSelection } from '../../../../stores/ai-store/sessions'

export const ATTACHED_USERS_CONTEXT: AttachedSelection = {
  tabId: 'tab-1',
  sql: 'SELECT * FROM users WHERE active = 1',
  range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 40 },
}

export const LONG_ATTACHED_CONTEXT: AttachedSelection = {
  tabId: 'tab-1',
  sql: 'SELECT column1, column2, column3, column4, column5, column6 FROM very_long_table_name WHERE active = 1',
  range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 100 },
}

export const SINGLE_SELECT_ATTACHED_CONTEXT: AttachedSelection = {
  tabId: 'tab-1',
  sql: 'SELECT 1',
  range: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 10 },
}
