import { ASCENDING_SORT_WINDOW, BASE_ORDER_WINDOW } from './store.fixtures'

export const ASCENDING_SORT_VIEW_RESPONSE = {
  viewVersion: 2,
  viewRowCount: 3,
  totalRows: 3,
  firstWindow: ASCENDING_SORT_WINDOW,
}

export const CLEARED_SORT_VIEW_RESPONSE = {
  viewVersion: 3,
  viewRowCount: 3,
  totalRows: 3,
  firstWindow: BASE_ORDER_WINDOW,
}

export const BOOLEAN_SORT_VIEW_RESPONSE = {
  viewVersion: 2,
  viewRowCount: 1,
  totalRows: 1,
  firstWindow: { offset: 0, rows: [[true, false, 'x']], baseIndices: [0] },
}

export const CALL_CLEARED_SORT_VIEW_RESPONSE = {
  viewVersion: 2,
  viewRowCount: 3,
  totalRows: 3,
  firstWindow: BASE_ORDER_WINDOW,
}
