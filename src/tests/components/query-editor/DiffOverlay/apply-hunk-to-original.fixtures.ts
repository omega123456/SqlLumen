import type { LineChange } from '../../../../components/query-editor/diff-overlay-utils'

export const REPLACE_FIRST_LINE_CHANGE: LineChange = {
  originalStartLineNumber: 1,
  originalEndLineNumber: 1,
  modifiedStartLineNumber: 1,
  modifiedEndLineNumber: 1,
}

export const INSERT_AFTER_FIRST_LINE_CHANGE: LineChange = {
  originalStartLineNumber: 1,
  originalEndLineNumber: 0,
  modifiedStartLineNumber: 2,
  modifiedEndLineNumber: 2,
}

export const DELETE_SECOND_LINE_CHANGE: LineChange = {
  originalStartLineNumber: 2,
  originalEndLineNumber: 2,
  modifiedStartLineNumber: 1,
  modifiedEndLineNumber: 0,
}

export const REPLACE_FIRST_TWO_LINES_CHANGE: LineChange = {
  originalStartLineNumber: 1,
  originalEndLineNumber: 2,
  modifiedStartLineNumber: 1,
  modifiedEndLineNumber: 2,
}

export const DELETE_ONLY_LINE_CHANGE: LineChange = {
  originalStartLineNumber: 1,
  originalEndLineNumber: 1,
  modifiedStartLineNumber: 0,
  modifiedEndLineNumber: 0,
}
