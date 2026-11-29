import { describe, it, expect } from 'vitest'
import { TextTableLayout } from '../../../../components/shared/data-view/text-format'
import type { ColumnMeta } from '../../../../types/schema'
import {
  CONTROL_CHAR_ROWS,
  EXPECTED_CONTROL_CHAR_LINES,
  EXPECTED_CONTROL_CHAR_ROW_COUNT,
} from './text-format.expected'

const LONG_VALUE_LENGTH = 60
const MAX_COLUMN_WIDTH = 40
const EXPECTED_TRUNCATED_VALUE = `${'a'.repeat(MAX_COLUMN_WIDTH - 1)}…`
const EXPECTED_HEADER_LINE = 'val'.padEnd(MAX_COLUMN_WIDTH)
const EXPECTED_SEPARATOR_LINE = '─'.repeat(MAX_COLUMN_WIDTH)

describe('TextTableLayout', () => {
  it('returns empty text for zero columns', () => {
    const layout = TextTableLayout.fromRows([], [])
    expect(layout.fullText()).toBe('')
    expect(layout.lineLength).toBe(0)
  })

  it('truncates long values to max column width', () => {
    const cols: ColumnMeta[] = [{ name: 'val', dataType: 'VARCHAR' }]
    const longValue = 'a'.repeat(LONG_VALUE_LENGTH)
    const layout = TextTableLayout.fromRows(cols, [[longValue]])
    const lines = layout.fullText().split('\n')

    expect(lines).toEqual([EXPECTED_HEADER_LINE, EXPECTED_SEPARATOR_LINE, EXPECTED_TRUNCATED_VALUE])
    expect(layout.separatorLine()).toBe(EXPECTED_SEPARATOR_LINE)
    expect(layout.lineLength).toBe(MAX_COLUMN_WIDTH)
  })

  it('keeps every row on one aligned line when values hold line breaks, tabs and control characters', () => {
    const cols: ColumnMeta[] = [
      { name: 'address', dataType: 'TEXT' },
      { name: 'id', dataType: 'INT' },
    ]
    const layout = TextTableLayout.fromRows(cols, CONTROL_CHAR_ROWS)

    expect(layout.rowCount).toBe(EXPECTED_CONTROL_CHAR_ROW_COUNT)
    expect(layout.fullText().split('\n')).toEqual(EXPECTED_CONTROL_CHAR_LINES)
  })
})
