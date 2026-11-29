import { describe, expect, it } from 'vitest'
import { translateSubsetInsertIndex } from '../../../../components/workspace/workspace-tab-rail/tab-rail-model'

const EXPECTED_INSERT_BEFORE_C_INDEX = 2
const PAST_END_SUBSET_INDEX = 2
const FULL_LIST_LENGTH = 3

describe('translateSubsetInsertIndex', () => {
  const lists = { visibleTabIds: ['a', 'c'], allMovableTabIds: ['a', 'b', 'c', 'd'] }

  it('inserts before the next visible tab in the full list', () => {
    expect(translateSubsetInsertIndex(lists, 1)).toBe(EXPECTED_INSERT_BEFORE_C_INDEX)
  })

  it('falls back to the full length when the last visible tab is unknown', () => {
    expect(
      translateSubsetInsertIndex(
        { visibleTabIds: ['x', 'y'], allMovableTabIds: ['a', 'b', 'c'] },
        PAST_END_SUBSET_INDEX
      )
    ).toBe(FULL_LIST_LENGTH)
  })
})
