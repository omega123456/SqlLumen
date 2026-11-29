import type * as MonacoType from 'monaco-editor'

export const HIGHLIGHT_SQL_LINES = [
  'SELECT id, name',
  'FROM users',
  'WHERE id > 10 AND name IS NOT NULL',
]

export interface CaretSelectionSpan {
  line: number
  startColumn: number
  endColumn: number
  endLine?: number
}

export const CARET_INSIDE_ID_SPAN: CaretSelectionSpan = {
  line: 1,
  startColumn: 9,
  endColumn: 9,
}

export const NAME_DOUBLE_CLICKED_SPAN: CaretSelectionSpan = {
  line: 1,
  startColumn: 12,
  endColumn: 16,
}

export const CARET_AFTER_COMMA_SPAN: CaretSelectionSpan = {
  line: 3,
  startColumn: 10,
  endColumn: 10,
}

export const SELECTION_PAST_ID_SPAN: CaretSelectionSpan = {
  line: 1,
  startColumn: 8,
  endColumn: 14,
}

export const MULTI_LINE_SELECTION_SPAN: CaretSelectionSpan = {
  line: 1,
  startColumn: 8,
  endColumn: 3,
  endLine: 2,
}

export const EXPECTED_ID_OCCURRENCE_RANGE: MonacoType.IRange = {
  startLineNumber: 3,
  startColumn: 7,
  endLineNumber: 3,
  endColumn: 9,
}

export const EXPECTED_NAME_OCCURRENCE_RANGE: MonacoType.IRange = {
  startLineNumber: 3,
  startColumn: 19,
  endLineNumber: 3,
  endColumn: 23,
}
