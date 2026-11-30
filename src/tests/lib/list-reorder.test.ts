import { describe, expect, it } from 'vitest'
import { movedToInsertIndex } from '../../lib/list-reorder'

const ITEMS = ['a', 'b', 'c', 'd']
const LAST_ITEM_INDEX = 3

describe('list reorder', () => {
  it('moves an item forward to the slot before the insert index', () => {
    expect(movedToInsertIndex(ITEMS, { sourceIndex: 0, insertIndex: LAST_ITEM_INDEX })).toEqual([
      'b',
      'c',
      'a',
      'd',
    ])
  })

  it('moves an item backward to the insert index', () => {
    expect(movedToInsertIndex(ITEMS, { sourceIndex: LAST_ITEM_INDEX, insertIndex: 1 })).toEqual([
      'a',
      'd',
      'b',
      'c',
    ])
  })
})
