export const TARGET_TAB_BOUNDS = { left: 100, width: 80 }
export const LEFT_HALF_REORDER_INPUT = {
  draggingIndex: 3,
  targetIndex: 1,
  pointerClientX: 120,
}
export const RIGHT_HALF_REORDER_INPUT = {
  draggingIndex: 0,
  targetIndex: 1,
  pointerClientX: 170,
}
export const EXPECTED_AFTER_REORDER_TARGET = {
  targetIndex: 1,
  indicator: 'after' as const,
  insertIndex: 2,
}
