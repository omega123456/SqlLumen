import { describe, expect, it } from 'vitest'
import { formatCount, formatRowCountParts, type RowCountInput } from '../../lib/format-row-count'

const SAMPLE_ROW_COUNT = 12_340

const base: RowCountInput = {
  viewRowCount: SAMPLE_ROW_COUNT,
  totalRows: SAMPLE_ROW_COUNT,
  isFiltered: false,
  truncated: false,
  autoLimitApplied: false,
  appliedRowLimit: null,
}

function formatRowCountAsToolbarLine(input: RowCountInput): string {
  const parts = formatRowCountParts(input)
  return parts.segment ? `${parts.count} · ${parts.segment}` : parts.count
}

describe('formatRowCountParts as one line (wireframe 3)', () => {
  it('formats a plain count with locale separators', () => {
    expect(formatRowCountAsToolbarLine(base)).toBe('12,340 rows')
  })

  it('uses the singular for one row', () => {
    expect(formatRowCountAsToolbarLine({ ...base, viewRowCount: 1, totalRows: 1 })).toBe('1 row')
  })
})

const LARGE_ROW_COUNT = 1_234_567

describe('formatCount / formatRowRange', () => {
  it('formats numbers with locale separators', () => {
    expect(formatCount(LARGE_ROW_COUNT)).toBe('1,234,567')
  })
})
