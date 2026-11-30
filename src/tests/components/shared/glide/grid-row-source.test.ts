import { describe, expect, it, vi } from 'vitest'
import {
  createArrayRowSource,
  resolveRowRange,
  type GridRowSource,
} from '../../../../components/shared/glide/grid-row-source'
import {
  BEFORE_FIRST_ROW_INDEX,
  EXPECTED_FIRST_THREE_ROWS,
  FIRST_THREE_ROWS_RANGE,
  FIRST_THREE_ROW_INDICES,
  FIRST_TWO_ROWS_RANGE,
  OUT_OF_RANGE_ROW_INDEX,
  TWO_ARRAY_ROWS,
  WINDOWED_ROW_COUNT,
} from './grid-row-source.fixtures'

type Row = { id: number }

function windowedSource(loaded: Set<number>, rowCount: number): GridRowSource<Row> {
  return {
    kind: 'windowed',
    rowCount: rowCount,
    getRow: (index) => (loaded.has(index) ? { id: index } : undefined),
    isLoaded: (index) => loaded.has(index),
    readRange: vi.fn(async ([start, end]) =>
      Array.from({ length: end - start }, (_, offset) => ({ id: start + offset }))
    ),
  }
}

describe('createArrayRowSource', () => {
  it('serves every row of the array and reports them loaded', () => {
    const rows = TWO_ARRAY_ROWS
    const source = createArrayRowSource(rows)
    expect(source.kind).toBe('array')
    expect(source.rowCount).toBe(rows.length)
    expect(source.getRow(1)).toBe(rows[1])
    expect(source.getRow(OUT_OF_RANGE_ROW_INDEX)).toBeUndefined()
    expect(source.isLoaded(0)).toBe(true)
    expect(source.isLoaded(BEFORE_FIRST_ROW_INDEX)).toBe(false)
    expect(source.isLoaded(rows.length)).toBe(false)
  })
})

describe('resolveRowRange', () => {
  it('returns loaded rows without fetching', async () => {
    const source = windowedSource(new Set(FIRST_THREE_ROW_INDICES), WINDOWED_ROW_COUNT)
    await expect(resolveRowRange(source, FIRST_THREE_ROWS_RANGE)).resolves.toEqual(
      EXPECTED_FIRST_THREE_ROWS
    )
    expect(source.readRange).not.toHaveBeenCalled()
  })

  it('fails when rows are missing and the source cannot fetch', async () => {
    const unfetchable = windowedSource(new Set(), FIRST_THREE_ROW_INDICES.length)
    const source: GridRowSource<Row> = { ...unfetchable, readRange: undefined }
    await expect(resolveRowRange(source, FIRST_TWO_ROWS_RANGE)).rejects.toThrow(/cannot fetch/)
  })
})
