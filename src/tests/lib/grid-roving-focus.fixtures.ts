import type { TileRect } from '../../lib/grid-roving-focus'

export interface TileNavigationCase {
  key: string
  currentIndex: number
  rects: TileRect[]
  expected: number
}

function tile(column: number, row: number): TileRect {
  const left = column * 100
  const top = row * 100
  return { left: left, top: top, right: left + 90, bottom: top + 90 }
}

const THREE_THEN_ONE = [tile(0, 0), tile(1, 0), tile(2, 0), tile(0, 1)]
const NEXT_SECTION = [...THREE_THEN_ONE, tile(1, 3)]

export const TILE_NAVIGATION_CASES: readonly TileNavigationCase[] = [
  { key: 'ArrowRight', currentIndex: 1, rects: THREE_THEN_ONE, expected: 2 },
  { key: 'ArrowRight', currentIndex: 3, rects: THREE_THEN_ONE, expected: 3 },
  { key: 'ArrowLeft', currentIndex: 0, rects: THREE_THEN_ONE, expected: 0 },
  { key: 'ArrowDown', currentIndex: 2, rects: THREE_THEN_ONE, expected: 3 },
  { key: 'ArrowDown', currentIndex: 3, rects: NEXT_SECTION, expected: 4 },
  { key: 'ArrowDown', currentIndex: 4, rects: NEXT_SECTION, expected: 4 },
  { key: 'ArrowUp', currentIndex: 4, rects: NEXT_SECTION, expected: 3 },
  { key: 'ArrowUp', currentIndex: 1, rects: THREE_THEN_ONE, expected: 1 },
  { key: 'Home', currentIndex: 2, rects: THREE_THEN_ONE, expected: 0 },
  { key: 'End', currentIndex: 0, rects: THREE_THEN_ONE, expected: 3 },
  { key: 'Enter', currentIndex: 1, rects: THREE_THEN_ONE, expected: 1 },
  { key: 'End', currentIndex: 0, rects: [], expected: 0 },
]
