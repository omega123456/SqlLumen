import type { RowRange } from '../../../../components/shared/glide/grid-row-source'

export const OUT_OF_RANGE_ROW_INDEX = 5
export const BEFORE_FIRST_ROW_INDEX = -1
export const WINDOWED_ROW_COUNT = 10
export const FIRST_THREE_ROW_INDICES = [0, 1, 2]
export const FIRST_THREE_ROWS_RANGE: RowRange = [0, 3]
export const FIRST_TWO_ROWS_RANGE: RowRange = [0, 2]
export const TWO_ARRAY_ROWS = [{ id: 1 }, { id: 2 }]
export const EXPECTED_FIRST_THREE_ROWS = [{ id: 0 }, { id: 1 }, { id: 2 }]
