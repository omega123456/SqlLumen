import React from 'react'
import { vi, type Mock } from 'vitest'
import { act, render } from '@testing-library/react'
import { CompactSelection, type GridSelection } from '@glideapps/glide-data-grid'
import {
  CanvasBaseGridView,
  type GridRowActions,
} from '../../../../../components/shared/glide/CanvasBaseGridView'
import * as GlideDataGridModule from '../../../../../components/shared/glide/GlideDataGrid'
import { lastGridProps } from '../../../../helpers/component-stub-utils'
import { createMockCanvasContext } from '../../../../helpers/glide-grid-harness'
import { replaceModuleExport } from '../../../../helpers/dom-test-utils'
import type {
  GridRowSource,
  RowRange,
} from '../../../../../components/shared/glide/grid-row-source'
import { useToastStore } from '../../../../../stores/toast-store'

export const mockGlideDataGrid = vi.fn()
export const mockSelectCell = vi.fn()
export const mockScrollToCell = vi.fn()

export type TestEditorProps = {
  target: { x: number; y: number; width: number; height: number }
  value: unknown
  onChange: (value: unknown) => void
  onFinishedEditing: () => void
}

export const rows = [{ id: 1, name: 'alpha', info: 'SELECT 1' }]

export const columns = [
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
]

export const foreignKey = {
  columnName: 'name',
  referencedDatabase: 'app',
  referencedTable: 'authors',
  referencedColumn: 'id',
  constraintName: 'fk_name_author',
}

export function installGlideDataGridStub(): void {
  mockGlideDataGrid.mockClear()
  mockSelectCell.mockClear()
  mockScrollToCell.mockClear()

  replaceModuleExport(
    GlideDataGridModule,
    'GlideDataGrid',
    React.forwardRef((props: Record<string, unknown>, ref: React.Ref<unknown>) => {
      mockGlideDataGrid(props)
      React.useImperativeHandle(ref, () => ({
        selectCell: mockSelectCell,
        scrollToCell: mockScrollToCell,
        element: null,
      }))
      return React.createElement(
        'div',
        { 'data-testid': props['data-testid'] as string | undefined },
        'glide'
      )
    }) as typeof GlideDataGridModule.GlideDataGrid
  )
}

export function mockCanvasContext(): CanvasRenderingContext2D {
  return createMockCanvasContext()
}

/**
 * CanvasBaseGridView in windowed mode (a row source backed by a page cache):
 * loading cells and the skeleton draw, visible-range reporting and repaint,
 * Glide's copy keybinding off, a never-fetching getCellsForSelection, and the
 * fetch-first Copy / Cut / Clear / Paste paths (D21, wireframe 8).
 */

export type Row = Record<string, unknown>

export const mockWindowedGlideDataGrid = vi.fn()
export const mockUpdateCells = vi.fn()

export const windowedColumns = [
  {
    key: 'name',
    displayName: 'Name',
    dataType: 'VARCHAR',
    editable: true,
    isBinary: false,
    isNullable: true,
    isPrimaryKey: false,
    isUniqueKey: false,
  },
]

export type ReadRange = NonNullable<GridRowSource<Row>['readRange']>

export interface FakeSource extends GridRowSource<Row> {
  readRange: Mock<ReadRange>
  onVisibleRangeChange: Mock<(range: RowRange) => void>
  emit: (range: RowRange, info?: { reseeded: boolean }) => void
}

/** A windowed source of `rowCount` rows where only `loaded` positions are in memory. */
export function fakeSource(
  rowCount: number,
  loaded: Set<number>,
  read: (range: RowRange) => Promise<Row[]> = async ([start, end]) =>
    Array.from({ length: end - start }, (_, offset) => ({ name: `row ${start + offset}` }))
): FakeSource {
  const listeners = new Set<(range: RowRange, info?: { reseeded: boolean }) => void>()
  return {
    kind: 'windowed',
    rowCount: rowCount,
    getRow: (index) => (loaded.has(index) ? { name: `row ${index}` } : undefined),
    isLoaded: (index) => loaded.has(index),
    onVisibleRangeChange: vi.fn<(range: RowRange) => void>(),
    readRange: vi.fn<ReadRange>(async (range, options) => {
      const rows = await read(range)
      options?.onProgress?.({ done: rows.length, total: rows.length })
      return rows
    }),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    emit: (range, info) => listeners.forEach((listener) => listener(range, info)),
  }
}

export function fakeRowActions(visible = false) {
  const finish = vi.fn(() => visible)
  const update = vi.fn()
  const actions: GridRowActions & { begin: ReturnType<typeof vi.fn> } = {
    begin: vi.fn(() => ({ update, finish })),
    onExpired: vi.fn(),
  }
  return { actions, update, finish }
}

export type GridProps = {
  rows: unknown[]
  rowCount?: number
  keybindings?: { copy: boolean; cut: boolean }
  getCellContent: (cell: [number, number]) => { kind: string; copyData?: string }
  getCellsForSelection?: (rect: { x: number; y: number; width: number; height: number }) => unknown
  onVisibleRegionChanged: (range: { x: number; y: number; width: number; height: number }) => void
  onKeyDown: (event: Record<string, unknown>) => void
  onDelete: (selection: GridSelection) => boolean
  onPaste: (target: [number, number], values: string[][]) => boolean
  onSelectionChange: (selection: GridSelection) => void
  selection: GridSelection
  drawCell: (args: Record<string, unknown>, drawContent: () => void) => void
}

export function gridProps(): GridProps {
  return lastGridProps<GridProps>(mockWindowedGlideDataGrid)
}

export function selection(
  rows: CompactSelection,
  current?: GridSelection['current']
): GridSelection {
  return { rows: rows, columns: CompactSelection.empty(), current: current }
}

export function rangeSelection(startRow: number, height: number): GridSelection {
  return selection(CompactSelection.empty(), {
    cell: [0, startRow],
    range: { x: 0, y: startRow, width: 1, height: height },
    rangeStack: [],
  })
}

export function keyEvent(key: string, extra: Record<string, unknown> = {}) {
  return {
    key: key,
    metaKey: false,
    ctrlKey: false,
    preventDefault: vi.fn(),
    cancel: vi.fn(),
    ...extra,
  }
}

export function setUpWindowedGridTest(): void {
  mockWindowedGlideDataGrid.mockClear()
  mockUpdateCells.mockClear()
  useToastStore.setState({ toasts: [] })
  replaceModuleExport(
    GlideDataGridModule,
    'GlideDataGrid',
    React.forwardRef((props: Record<string, unknown>, ref: React.Ref<unknown>) => {
      mockWindowedGlideDataGrid(props)
      React.useImperativeHandle(ref, () => ({
        selectCell: vi.fn(),
        scrollToCell: vi.fn(),
        updateCells: mockUpdateCells,
        element: null,
      }))
      return React.createElement('div', { 'data-testid': 'glide' }, 'glide')
    }) as typeof GlideDataGridModule.GlideDataGrid
  )
}

export function cleanUpWindowedGridTest(): void {
  vi.useRealTimers()
}

export function renderWindowed(
  source: GridRowSource<Row>,
  props: Partial<React.ComponentProps<typeof CanvasBaseGridView>> = {}
) {
  return render(
    <CanvasBaseGridView
      rows={[]}
      rowSource={source}
      columns={windowedColumns}
      editState={null}
      isEditMode={true}
      editableColumnKeys={new Set(['name'])}
      {...props}
    />
  )
}

export async function setSelection(next: GridSelection) {
  await act(async () => {
    gridProps().onSelectionChange(next)
  })
}

const SCROLL_ROW_COUNT = 20

export function textColumn(key: string, displayName: string) {
  return {
    key: key,
    displayName: displayName,
    dataType: 'VARCHAR',
    editable: false,
    isBinary: false,
    isNullable: false,
    isPrimaryKey: false,
    isUniqueKey: false,
  }
}

export function scrollRows(extraColumnKeys: readonly string[] = []) {
  return Array.from({ length: SCROLL_ROW_COUNT }, (_, index) => {
    const rowNumber = index + 1
    const extraCells = Object.fromEntries(
      extraColumnKeys.map((columnKey) => [columnKey, `${columnKey}-${rowNumber}`])
    )
    return { id: rowNumber, name: `row-${rowNumber}`, ...extraCells, info: 'SELECT 1' }
  })
}
