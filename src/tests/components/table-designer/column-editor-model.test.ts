import { describe, expect, it } from 'vitest'
import {
  applySignedness,
  cellsInDirection,
  clampSelection,
  defaultValueForMode,
  dragShiftFor,
  editStartKey,
  getSelectionAfterDelete,
  getSelectionAfterReorder,
  isModifiedCell,
  isNumericType,
  isTypeWithoutLength,
} from '../../../components/table-designer/column-editor-model'
import { createDefaultTabState } from '../../../stores/table-designer-store/designer-schema'
import type { TableDesignerTabState } from '../../../stores/table-designer-store'
import type { TableDesignerColumnDef } from '../../../types/schema'
import {
  BACKWARD_DRAG,
  CELLS_AFTER_FIRST_ROW_DEFAULT,
  FORWARD_DRAG,
} from './column-editor-model.expected'

const SHIFTED_UP = -1
const ROW_AFTER_DRAGGED_RANGE = 3
const LAST_OF_THREE_INDEX = 2
const THREE_COLUMNS = 3
const TWO_COLUMNS = 2
const BEYOND_LAST_COLUMN_INDEX = 5

function makeColumn(overrides: Partial<TableDesignerColumnDef> = {}): TableDesignerColumnDef {
  return {
    name: 'id',
    type: 'INT',
    typeModifier: '',
    length: '11',
    nullable: false,
    isPrimaryKey: true,
    isAutoIncrement: true,
    defaultValue: { tag: 'NO_DEFAULT' },
    comment: '',
    originalName: 'id',
    ...overrides,
  }
}

function alterTabWith(originalColumns: TableDesignerColumnDef[]): TableDesignerTabState {
  const tab = createDefaultTabState({
    mode: 'alter',
    connectionId: 'conn',
    databaseName: 'db',
    objectName: 'users',
  })
  return {
    ...tab,
    originalSchema: { ...tab.currentSchema, columns: originalColumns },
  }
}

describe('column type predicates', () => {
  it('detects types without a length and numeric types', () => {
    expect(isTypeWithoutLength('text')).toBe(true)
    expect(isTypeWithoutLength('VARCHAR')).toBe(false)
    expect(isNumericType(' bigint ')).toBe(true)
    expect(isNumericType('VARCHAR')).toBe(false)
  })
})

describe('signedness', () => {
  it('adds UNSIGNED in front of the preserved modifier tokens', () => {
    expect(applySignedness('ZEROFILL', 'UNSIGNED')).toBe('UNSIGNED ZEROFILL')
    expect(applySignedness(null, 'UNSIGNED')).toBe('UNSIGNED')
  })
})

describe('isModifiedCell', () => {
  it('never marks cells in create mode', () => {
    const tab = createDefaultTabState({
      mode: 'create',
      connectionId: 'conn',
      databaseName: 'db',
      objectName: '',
    })
    expect(isModifiedCell(tab, makeColumn(), 'name')).toBe(false)
  })

  it('marks every cell of a column added in alter mode', () => {
    const tab = alterTabWith([makeColumn()])
    const addedColumn = makeColumn({ name: 'email', originalName: '' })
    expect(isModifiedCell(tab, addedColumn, 'comment')).toBe(true)
  })
})

describe('default values', () => {
  it('builds a default value for each mode', () => {
    expect(defaultValueForMode('NO_DEFAULT', 'x')).toEqual({ tag: 'NO_DEFAULT' })
    expect(defaultValueForMode('NULL_DEFAULT', 'x')).toEqual({ tag: 'NULL_DEFAULT' })
    expect(defaultValueForMode('LITERAL', 'x')).toEqual({ tag: 'LITERAL', value: 'x' })
    expect(defaultValueForMode('unknown', 'now()')).toEqual({ tag: 'EXPRESSION', value: 'now()' })
  })
})

describe('row drag and selection', () => {
  it('shifts the rows passed by a drag', () => {
    expect(dragShiftFor(null, 1)).toBe(0)
    expect(dragShiftFor(FORWARD_DRAG, 1)).toBe(SHIFTED_UP)
    expect(dragShiftFor(FORWARD_DRAG, ROW_AFTER_DRAGGED_RANGE)).toBe(0)
    expect(dragShiftFor(BACKWARD_DRAG, 1)).toBe(1)
  })

  it('follows the selection through a reorder', () => {
    const { from, to } = FORWARD_DRAG
    expect(getSelectionAfterReorder(null, from, to)).toBeNull()
    expect(getSelectionAfterReorder(from, from, to)).toBe(to)
    expect(getSelectionAfterReorder(1, from, to)).toBe(0)
    expect(getSelectionAfterReorder(ROW_AFTER_DRAGGED_RANGE, from, to)).toBe(
      ROW_AFTER_DRAGGED_RANGE
    )
  })

  it('moves the selection after a delete', () => {
    expect(getSelectionAfterDelete(null, 0)).toBeNull()
    expect(getSelectionAfterDelete(LAST_OF_THREE_INDEX, LAST_OF_THREE_INDEX)).toBe(1)
    expect(getSelectionAfterDelete(0, 0)).toBeNull()
    expect(getSelectionAfterDelete(ROW_AFTER_DRAGGED_RANGE, 1)).toBe(LAST_OF_THREE_INDEX)
    expect(getSelectionAfterDelete(0, 1)).toBe(0)
  })

  it('clamps the selection to the last column', () => {
    expect(clampSelection(null, THREE_COLUMNS)).toBeNull()
    expect(clampSelection(1, 0)).toBeNull()
    expect(clampSelection(BEYOND_LAST_COLUMN_INDEX, THREE_COLUMNS)).toBe(LAST_OF_THREE_INDEX)
  })
})

describe('cell traversal', () => {
  it('keys edit baselines by row and cell', () => {
    expect(editStartKey({ rowIndex: LAST_OF_THREE_INDEX, cellKey: 'comment' })).toBe('2:comment')
  })

  it('walks forward across rows', () => {
    const cells = cellsInDirection({
      from: { rowIndex: 0, cellKey: 'default' },
      direction: 1,
      columnCount: TWO_COLUMNS,
    })
    expect(cells).toEqual(CELLS_AFTER_FIRST_ROW_DEFAULT)
  })
})
