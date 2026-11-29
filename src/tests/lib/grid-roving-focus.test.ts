import { describe, expect, it } from 'vitest'
import { isTileMoveKey, nextTileIndex } from '../../lib/grid-roving-focus'
import { TILE_NAVIGATION_CASES } from './grid-roving-focus.fixtures'

describe('nextTileIndex', () => {
  it.each(TILE_NAVIGATION_CASES)(
    '$key from $currentIndex',
    ({ key, currentIndex, rects, expected }) => {
      expect(nextTileIndex({ key: key, currentIndex: currentIndex, rects: rects })).toBe(expected)
    }
  )

  it('knows which keys move focus', () => {
    expect(isTileMoveKey('ArrowUp')).toBe(true)
    expect(isTileMoveKey('e')).toBe(false)
  })
})
