import type { RowRange } from '../../../../../components/shared/glide/grid-row-source'

export const RESIZED_COLUMN_WIDTH = 222
export const AUTO_SIZED_COLUMN_WIDTH = 321

export const FOREIGN_KEY_CELL_RECT = { x: 10, y: 20, width: 100, height: 24 }
export const FOREIGN_KEY_TEXT_CLIP_RECT_ARGS = [10, 20, 72, 24]
export const SEARCH_HIGHLIGHT_CELL_RECT = { x: 1, y: 2, width: 3, height: 4 }
export const SEARCH_HIGHLIGHT_FILL_RECT_ARGS = [1, 2, 3, 4]
export const HEADER_TITLE_TEXT_POSITION = [8, 19]

export const OUT_OF_RANGE_PASTE_TARGET: [number, number] = [5, 0]
export const SCROLLED_REGION = { x: 3, y: 4, width: 10, height: 5 }
export const SCROLL_TRANSLATE_X = 11
export const SCROLL_TRANSLATE_Y = 22
export const PIXEL_OFFSET_REGION = { x: 2, y: 7, width: 4, height: 3 }
export const PIXEL_OFFSET_TRANSLATE_X = 128
export const PIXEL_OFFSET_TRANSLATE_Y = 512
export const BOTH_CHECKED_ROW_INDICES = [0, 1]

export const RESTORED_ROW_REGION = { x: 0, y: 7, width: 10, height: 5 }
export const RESTORED_ROW_THIRD_COLUMN_REGION = { x: 2, y: 7, width: 10, height: 5 }
export const TOP_LEFT_REGION = { x: 0, y: 0, width: 10, height: 5 }
export const USER_SCROLLED_REGION = { x: 3, y: 9, width: 10, height: 5 }
export const RETRY_USER_SCROLLED_REGION = { x: 2, y: 10, width: 10, height: 5 }
export const ECHOED_USER_SCROLLED_REGION = { x: 4, y: 11, width: 10, height: 5 }
export const SMALL_TRANSLATE_X = 3
export const SMALL_TRANSLATE_Y = 7
export const RESTORED_SCROLL_CELL = { rowIdx: 7, idx: 0 }
export const RESTORED_THIRD_COLUMN_SCROLL_CELL = { rowIdx: 7, idx: 2 }
export const REAPPLIED_SCROLL_CELL = { rowIdx: 14, idx: 0 }

export const WINDOWED_ROW_COUNT = 5000
export const UNLOADED_ROW_INDEX = 4000
export const SMALL_ROW_COUNT = 10
export const CHECKED_SOURCE_ROW_COUNT = 100
export const SELECT_ALL_ROW_COUNT = 100000
export const MULTI_CHUNK_ROW_COUNT = 12340
export const THREE_ROW_HEIGHT = 3
export const TWO_ROW_HEIGHT = 2
export const FIRST_THREE_ROW_INDICES = [0, 1, 2]

export const UNLOADED_SKELETON_ROW = 5
export const SKELETON_CELL_RECT = { x: 0, y: 0, width: 120, height: 28 }
export const SKELETON_CELL_THEME = { cellHorizontalPadding: 10, editorFontSize: '13px' }
export const SKELETON_BAR_RECT_ARGS = [10, 8, 100, 13]

export const VISIBLE_REGION_AT_ROW_100 = { x: 0, y: 100, width: 1, height: 3 }
export const VISIBLE_RANGE_AT_ROW_100: RowRange = [100, 103]
export const LOADED_RANGE_COVERING_VISIBLE: RowRange = [0, 500]
export const LOADED_RANGE_OUTSIDE_VISIBLE: RowRange = [1000, 1500]
export const REPAINTED_VISIBLE_CELLS = [
  [0, 100],
  [0, 101],
  [0, 102],
]
export const FULL_WINDOWED_RANGE: RowRange = [0, 5000]
export const VISIBLE_REGION_AT_ROW_4000 = { x: 0, y: 4000, width: 1, height: 20 }
export const VISIBLE_RANGE_AT_ROW_4000: RowRange = [4000, 4020]

export const LOADING_ROW_INDEX = 50
export const SELECT_ALL_RANGE: [number, number] = [0, 100000]
export const SELECT_ALL_RANGES = [[0, 100000]]
export const INITIAL_CHECKED_RANGES: Array<[number, number]> = [[0, 2]]

export const FIRST_THREE_ROWS_RANGE: RowRange = [0, 3]
export const UNLOADED_PASTE_ROW = 3000
export const UNLOADED_PASTE_TARGET: [number, number] = [0, 3000]
export const UNLOADED_PASTE_FETCH_RANGE: RowRange = [3000, 3001]
export const UNLOADED_PASTE_REST_OF_LINE = [
  [3000, 'b', 'q1'],
  [3000, 'c', 'r1'],
]
export const LAST_ROW_INDEX = 4999
export const LAST_ROW_SECOND_COLUMN_TARGET: [number, number] = [1, 4999]
export const LAST_ROW_CLIPPED_PASTE = [[4999, 'c', 'q1']]
export const SKIPPED_COLUMN_PASTE_ROW = 100
export const SKIPPED_COLUMN_PASTE_TARGET: [number, number] = [0, 100]
export const SKIPPED_COLUMN_REST_OF_LINE = [[100, 'c', 'r1']]
export const LIST_CELL_PASTE_TARGET: [number, number] = [0, 200]
export const LIST_CELL_PASTED_VALUES = [
  [200, 'b', 'q1'],
  [200, 'c', 'r1'],
]
export const READ_ONLY_PASTE_TARGET: [number, number] = [0, 10]

export const ID_NAME_EMAIL_COLUMNS = [
  {
    key: 'id',
    displayName: 'ID',
    dataType: 'INT',
    editable: false,
    isBinary: false,
    isNullable: false,
    isPrimaryKey: true,
    isUniqueKey: false,
  },
  {
    key: 'name',
    displayName: 'Name',
    dataType: 'VARCHAR',
    editable: false,
    isBinary: false,
    isNullable: false,
    isPrimaryKey: false,
    isUniqueKey: false,
  },
  {
    key: 'email',
    displayName: 'Email',
    dataType: 'VARCHAR',
    editable: false,
    isBinary: false,
    isNullable: false,
    isPrimaryKey: false,
    isUniqueKey: false,
  },
]
export const ID_NAME_EMAIL_ROWS = [{ id: 1, name: 'alpha', email: 'a@b.com' }]

export const THREE_SAMPLE_ROWS = [
  { id: 1, name: 'alpha', info: 'SELECT 1' },
  { id: 2, name: 'beta', info: 'SELECT 2' },
  { id: 3, name: 'gamma', info: 'SELECT 3' },
]
export const TWO_SAMPLE_ROWS = [
  { id: 1, name: 'alpha' },
  { id: 2, name: 'beta' },
]
export const BETA_ROW = { id: 2, name: 'beta', info: 'SELECT 2' }

export const FK_CLICK_BOUNDS = { x: 0, y: 0, width: 100, height: 20 }
export const FK_RIGHT_EDGE_CLICK_X = 90
export const ENUM_CELL_RECT = { x: 0, y: 0, width: 100, height: 24 }
export const ENUM_RIGHT_EDGE_CLICK_X = 95
export const OUT_OF_BOUNDS_COLUMN_CELL = { rowIdx: 0, idx: 99 }
export const ASCII_CONTROL_CHAR_COUNT = 32
export const THIRD_COLUMN_CELL = { rowIdx: 0, idx: 2 }

export const MULTILINE_EDITOR_TARGET = { x: 0, y: 0, width: 120, height: 32 }
export const HEADER_DRAW_THEME = {
  bgSearchResult: 'highlight',
  textHeaderSelected: 'selected-text',
  textHeader: 'text',
  headerFontStyle: '12px',
  fontFamily: 'sans-serif',
  cellHorizontalPadding: 8,
}
export const HEADER_DRAW_RECT = { x: 0, y: 0, width: 100, height: 30 }
export const MISSING_COLUMN_INDEX = 99

export const INITIAL_RESTORED_SCROLL_CELL = { scrollRow: 7, scrollCol: 0 }
export const ECHOED_USER_SCROLL_CELL = { scrollRow: 11, scrollCol: 4 }
export const REAPPLIED_INITIAL_SCROLL_CELL = { scrollRow: 14, scrollCol: 0 }
export const THIRD_COLUMN_INITIAL_SCROLL_CELL = { scrollRow: 7, scrollCol: 2 }

export const INFO_CELL_BOUNDS = { x: 1, y: 2, width: 3, height: 4 }
export const INFO_AFFORDANCE_BOUNDS = { x: 1, y: 2, width: 120, height: 32 }
export const INFO_AFFORDANCE_CLICK_X = 110
export const PREFIX_CHECKBOX_COLUMN_WIDTH = 34
