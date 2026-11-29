import { describe, expect, it } from 'vitest'
import {
  MATERIALIZER_MAX_ENTRIES,
  createWindowRowMaterializer,
  materializeRow,
  toCachedRow,
} from '../../lib/result-row-materializer'

const TWO_COLUMNS = 2

describe('materializeRow', () => {
  it('builds a { __rowIdx, __baseIdx, col_N } object with null for missing cells', () => {
    expect(
      materializeRow({ position: 4, baseIndex: 17, row: ['a'], columnCount: TWO_COLUMNS })
    ).toEqual({
      __rowIdx: 4,
      __baseIdx: 17,
      col_0: 'a',
      col_1: null,
    })
  })
})

describe('toCachedRow', () => {
  it('uses -1 when the object has no base index (the clone draft)', () => {
    expect(toCachedRow({ __rowIdx: 3, col_0: 'draft' }, TWO_COLUMNS)).toEqual({
      row: ['draft', null],
      baseIndex: -1,
    })
  })
})

describe('createWindowRowMaterializer', () => {
  it('reset forgets every object and applies the new column count', () => {
    const materializer = createWindowRowMaterializer(1)
    const row = ['a', 'b']
    const first = materializer.get(0, 0, row)
    materializer.reset(TWO_COLUMNS)
    const second = materializer.get(0, 0, row)
    expect(second).not.toBe(first)
    expect(second).toEqual({ __rowIdx: 0, __baseIdx: 0, col_0: 'a', col_1: 'b' })
  })

  it('stays bounded: past the cap it starts over instead of growing', () => {
    const materializer = createWindowRowMaterializer(1)
    const row = ['x']
    const first = materializer.get(0, 0, row)
    for (let index = 1; index <= MATERIALIZER_MAX_ENTRIES; index++) {
      materializer.get(index, index, row)
    }
    // The map was reset when the cap was reached, so the first object is gone.
    expect(materializer.get(0, 0, row)).not.toBe(first)
  })
})
