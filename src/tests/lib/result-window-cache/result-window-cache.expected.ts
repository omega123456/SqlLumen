import { FIRST_WINDOW_ROWS } from '../../helpers/shared-ipc-fixtures'

export const EXPECTED_FIRST_WINDOW_POSITIONS = Array.from(
  { length: FIRST_WINDOW_ROWS },
  (_, position) => position
)

export const EXPECTED_FIRST_LOADED_ROW = { row: [0], baseIndex: 0 }
export const EXPECTED_LAST_FIRST_WINDOW_ROW = {
  row: [FIRST_WINDOW_ROWS - 1],
  baseIndex: FIRST_WINDOW_ROWS - 1,
}

export const EXPECTED_SEED_SURFACE_METADATA = {
  viewVersion: 1,
  viewRowCount: 1200,
}

export const EXPECTED_SAVED_EDIT_UNCHANGED_ROW = [4]
export const EXPECTED_SMALL_SEED_RANGE: [number, number] = [0, 3]
export const EXPECTED_PREFETCH_OFFSETS = [1500, 2000]
export const EXPECTED_PREFETCH_NOTIFIED_RANGE: [number, number] = [2000, 2500]
export const EXPECTED_STALE_WINDOW_OFFSETS = [1500, 2000]
export const EXPECTED_STALE_AND_REFRESHED_WINDOW_OFFSETS = [1500, 2000, 2500]
export const EXPECTED_DUPLICATE_PAGE_SEVEN_OFFSETS = [3500, 3500]
export const EXPECTED_FAILED_WINDOW_RANGE: [number, number] = [2100, 2120]
export const EXPECTED_PENDING_WINDOW_RANGE: [number, number] = [2100, 2110]
export const EXPECTED_CLEARED_SURFACE_METADATA = { viewRowCount: 10 }
