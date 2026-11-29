import { SEMANTIC_TOKEN_LEGEND } from '../../../../components/query-editor/semantic-highlighting/semantic-token-legend'
import type { SqlIdentifierKind, SqlIdentifierSpan } from '../../../../workers/sql-identifier-types'

const IDENTIFIER_LENGTH = 3

function span(kind: SqlIdentifierKind, lineNumber: number, startColumn: number): SqlIdentifierSpan {
  return {
    kind: kind,
    range: { lineNumber: lineNumber, startColumn: startColumn, length: IDENTIFIER_LENGTH },
  }
}

function typeIndex(kind: SqlIdentifierKind): number {
  return SEMANTIC_TOKEN_LEGEND.tokenTypes.indexOf(kind)
}

export const UNORDERED_SPANS = [
  span('column', 2, 5),
  span('table', 1, 15),
  span('tableAlias', 1, 8),
  span('function', 2, 12),
]

export const DELTA_ENCODED_TOKENS = [
  ...[0, 7, 3, typeIndex('tableAlias'), 0],
  ...[0, 7, 3, typeIndex('table'), 0],
  ...[1, 4, 3, typeIndex('column'), 0],
  ...[0, 7, 3, typeIndex('function'), 0],
]
