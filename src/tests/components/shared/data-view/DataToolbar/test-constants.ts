import type { DataViewFilter } from '../../../../../components/shared/data-view/toolbar/use-data-filter'
import { TEST_TAB_ID } from '../../../../helpers/test-constants'

export const REMAINING_ROWS_AFTER_SINGLE_DELETE = 2
export const LONG_RUNNING_VIEW_ROW_COUNT = 5000
export const LONG_RUNNING_CHECKED_COUNT = 4200
export const EXCEED_DELETE_LIMIT_COUNT = 100000
export const WINDOWED_COPY_ROW_COUNT = 3000
export const TOOLBAR_TAB_ID = TEST_TAB_ID

export const CLOSED_FILTER: DataViewFilter = {
  isFilterDialogOpen: false,
  filterColumns: [],
  initialConditions: [],
  openFilterDialog: () => {},
  closeFilterDialog: () => {},
  applyFilter: () => {},
  clearFilter: () => {},
}
