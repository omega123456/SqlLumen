import { describe, it, expect } from 'vitest'
import {
  splitStatements,
  findStatementAtCursor,
  cursorToOffset,
} from '../../../components/query-editor/sql-parser-utils'

const FIRST_STATEMENT_CURSOR_OFFSET = 5
const SECOND_STATEMENT_END_OFFSET = 18
const SECOND_LINE_NUMBER = 2
const SECOND_LINE_START_OFFSET = 9

describe('splitStatements', () => {
  it('ignores semicolons inside block comments', () => {
    const sql = 'SELECT 1 /* ; comment */ FROM t;'
    const statements = splitStatements(sql)
    expect(statements.map((statement) => statement.sql)).toEqual([
      'SELECT 1 /* ; comment */ FROM t',
    ])
  })

  it('handles escaped quotes in strings', () => {
    const sql = "SELECT 'it\\'s;here' FROM t;"
    const statements = splitStatements(sql)
    expect(statements.map((statement) => statement.sql)).toEqual(["SELECT 'it\\'s;here' FROM t"])
  })
})

describe('findStatementAtCursor', () => {
  it('finds statement containing cursor', () => {
    const sql = 'SELECT 1; SELECT 2;'
    const statements = splitStatements(sql)
    const found = findStatementAtCursor(statements, FIRST_STATEMENT_CURSOR_OFFSET)
    expect(found?.sql).toBe('SELECT 1')
  })

  it('returns last statement when cursor is at end', () => {
    const sql = 'SELECT 1; SELECT 2;'
    const statements = splitStatements(sql)
    const found = findStatementAtCursor(statements, SECOND_STATEMENT_END_OFFSET)
    expect(found?.sql).toBe('SELECT 2')
  })
})

describe('cursorToOffset', () => {
  it('converts line 1, col 1 to offset 0', () => {
    expect(cursorToOffset('SELECT 1', 1, 1)).toBe(0)
  })

  it('converts line 2, col 1 to correct offset', () => {
    const sql = 'SELECT 1\nFROM t'
    expect(cursorToOffset(sql, SECOND_LINE_NUMBER, 1)).toBe(SECOND_LINE_START_OFFSET)
  })
})
