import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from '@testing-library/react'
import { CanvasBaseGridView } from '../../../../../components/shared/glide/CanvasBaseGridView'
import { expectToast } from '../../../../ipc-mock'
import type {
  GridRowSource,
  RowRange,
} from '../../../../../components/shared/glide/grid-row-source'
import { useToastStore } from '../../../../../stores/toast-store'
import {
  LAST_ROW_CLIPPED_PASTE,
  LAST_ROW_INDEX,
  LAST_ROW_SECOND_COLUMN_TARGET,
  LIST_CELL_PASTED_VALUES,
  LIST_CELL_PASTE_TARGET,
  READ_ONLY_PASTE_TARGET,
  SKIPPED_COLUMN_PASTE_ROW,
  SKIPPED_COLUMN_PASTE_TARGET,
  SKIPPED_COLUMN_REST_OF_LINE,
  THREE_ROW_HEIGHT,
  UNLOADED_PASTE_FETCH_RANGE,
  UNLOADED_PASTE_REST_OF_LINE,
  UNLOADED_PASTE_ROW,
  UNLOADED_PASTE_TARGET,
  WINDOWED_ROW_COUNT,
} from './CanvasBaseGridView.fixtures'
import {
  windowedColumns,
  fakeSource,
  fakeRowActions,
  gridProps,
  rangeSelection,
  renderWindowed,
  installGlideDataGridStub,
  setUpWindowedGridTest,
  cleanUpWindowedGridTest,
} from './test-helpers'
import type { Row, FakeSource } from './test-helpers'

beforeEach(() => {
  installGlideDataGridStub()
})

describe('windowed rendering and actions over unloaded rows', () => {
  beforeEach(() => {
    setUpWindowedGridTest()
  })
  afterEach(() => {
    cleanUpWindowedGridTest()
  })

  describe('CanvasBaseGridView — windowed Clear and multi-cell Paste', () => {
    const blockColumns = ['a', 'b', 'c'].map((key) => ({
      ...windowedColumns[0],
      key: key,
      displayName: key.toUpperCase(),
    }))

    const blockRow = (index: number): Row => ({
      a: `a${index}`,
      b: `b${index}`,
      c: `c${index}`,
    })

    /** A windowed three-column source where only `loaded` positions are in memory. */
    function blockSource(
      loaded: Set<number>,
      read: (range: RowRange) => Promise<Row[]> = async ([start, end]) =>
        Array.from({ length: end - start }, (_, offset) => blockRow(start + offset))
    ): FakeSource {
      const source = fakeSource(WINDOWED_ROW_COUNT, loaded, read)
      return { ...source, getRow: (index) => (loaded.has(index) ? blockRow(index) : undefined) }
    }

    function renderBlock(
      source: GridRowSource<Row>,
      props: Partial<React.ComponentProps<typeof CanvasBaseGridView>> = {}
    ) {
      return renderWindowed(source, {
        columns: blockColumns,
        editableColumnKeys: new Set(['a', 'b', 'c']),
        ...props,
      })
    }

    const clipboard = [
      ['p1', 'q1', 'r1'],
      ['p2', 'q2', 'r2'],
    ]

    it('shows Clear failed when the rows to clear cannot be loaded', async () => {
      const onCellValueChange = vi.fn()
      renderWindowed(
        fakeSource(WINDOWED_ROW_COUNT, new Set(), async () => {
          throw new Error('offline')
        }),
        { onCellValueChange }
      )
      await act(async () => {
        gridProps().onDelete(rangeSelection(0, THREE_ROW_HEIGHT))
      })
      expect(onCellValueChange).not.toHaveBeenCalled()
      await expectToast('error', 'Clear failed')
      await expectToast(
        'error',
        "Couldn't load all selected rows. No cells were cleared. Try again."
      )
    })

    it('pastes only the first line of a block into an unloaded row and warns about the rest', async () => {
      const onCellValueChange = vi.fn()
      const onCellClipboardEdit = vi.fn(async () => true)
      const { actions } = fakeRowActions(true)
      const source = blockSource(new Set())
      renderBlock(source, {
        onCellValueChange: onCellValueChange,
        onCellClipboardEdit: onCellClipboardEdit,
        rowActions: actions,
      })
      let handled = true
      await act(async () => {
        handled = gridProps().onPaste(UNLOADED_PASTE_TARGET, clipboard)
      })
      expect(handled).toBe(false)
      // Only the target row is fetched: the other lines are never pasted.
      expect(source.readRange).toHaveBeenCalledExactlyOnceWith(
        UNLOADED_PASTE_FETCH_RANGE,
        expect.anything()
      )
      expect(actions.begin).toHaveBeenCalledWith('Pasting', 1, undefined)
      expect(onCellClipboardEdit).toHaveBeenCalledExactlyOnceWith({
        rowIdx: UNLOADED_PASTE_ROW,
        rowData: blockRow(UNLOADED_PASTE_ROW),
        columnKey: 'a',
        action: 'paste',
        text: 'p1',
      })
      // The rest of line 1 goes to the same row once it is being edited.
      expect(onCellValueChange.mock.calls).toEqual(UNLOADED_PASTE_REST_OF_LINE)
      await expectToast('success', '1 row updated.')
      await expectToast('warning', 'Pasted one row')
      await expectToast('warning', 'only the first of 2 lines was pasted')
    })

    it('pastes the first line of a loaded target itself, never through Glide', async () => {
      const onCellValueChange = vi.fn()
      const onCellClipboardEdit = vi.fn(async () => true)
      const source = blockSource(new Set([0, 1]))
      renderBlock(source, { onCellValueChange, onCellClipboardEdit })
      let handled = true
      await act(async () => {
        handled = gridProps().onPaste([0, 0], clipboard)
      })
      expect(handled).toBe(false)
      expect(source.readRange).not.toHaveBeenCalled()
      expect(onCellClipboardEdit).toHaveBeenCalledWith(
        expect.objectContaining({ rowIdx: 0, columnKey: 'a', text: 'p1' })
      )
      // Nothing from line 2 reaches the row being edited.
      expect(onCellValueChange.mock.calls).toEqual([
        [0, 'b', 'q1'],
        [0, 'c', 'r1'],
      ])
      await expectToast('warning', 'Pasted one row')
    })

    it('clips the pasted line to the grid and shows no warning for a single line', async () => {
      const onCellValueChange = vi.fn()
      const source = blockSource(new Set([LAST_ROW_INDEX]))
      renderBlock(source, {
        onCellValueChange: onCellValueChange,
        onCellClipboardEdit: vi.fn(async () => true),
      })
      await act(async () => {
        // Starts at column B: the third clipboard column falls off the grid.
        gridProps().onPaste(LAST_ROW_SECOND_COLUMN_TARGET, [clipboard[0]])
      })
      expect(source.readRange).not.toHaveBeenCalled()
      expect(onCellValueChange.mock.calls).toEqual(LAST_ROW_CLIPPED_PASTE)
      expect(useToastStore.getState().toasts).toEqual([])
    })

    it('applies nothing more when the row could not be put into edit', async () => {
      const onCellValueChange = vi.fn()
      const onCellClipboardEdit = vi.fn(async () => false)
      renderBlock(blockSource(new Set([0])), { onCellValueChange, onCellClipboardEdit })
      await act(async () => {
        gridProps().onPaste([0, 0], clipboard)
      })
      expect(onCellClipboardEdit).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ rowIdx: 0, columnKey: 'a', text: 'p1' })
      )
      expect(onCellValueChange).not.toHaveBeenCalled()
      expect(useToastStore.getState().toasts).toEqual([])
    })

    it('writes nothing when the fetch for the paste target fails', async () => {
      const onCellValueChange = vi.fn()
      const onCellClipboardEdit = vi.fn(async () => true)
      const source = blockSource(new Set([0]), async () => {
        throw new Error('offline')
      })
      renderBlock(source, { onCellValueChange, onCellClipboardEdit })
      await act(async () => {
        gridProps().onPaste([0, 1], clipboard)
      })
      expect(onCellValueChange).not.toHaveBeenCalled()
      expect(onCellClipboardEdit).not.toHaveBeenCalled()
      await expectToast('error', 'Paste failed')
      await expectToast('error', "Couldn't load all target rows. Nothing was pasted. Try again.")
    })

    it('skips non-editable columns, starting the edit on the first editable one', async () => {
      const onCellValueChange = vi.fn()
      const onCellClipboardEdit = vi.fn(async () => true)
      const source = blockSource(new Set())
      renderBlock(source, {
        columns: blockColumns.map((column) =>
          column.key === 'a' ? { ...column, editable: false } : column
        ),
        editableColumnKeys: new Set(['b', 'c']),
        onCellValueChange: onCellValueChange,
        onCellClipboardEdit: onCellClipboardEdit,
      })
      await act(async () => {
        gridProps().onPaste(SKIPPED_COLUMN_PASTE_TARGET, [clipboard[0]])
      })
      expect(onCellClipboardEdit).toHaveBeenCalledWith(
        expect.objectContaining({ rowIdx: SKIPPED_COLUMN_PASTE_ROW, columnKey: 'b', text: 'q1' })
      )
      expect(onCellValueChange.mock.calls).toEqual(SKIPPED_COLUMN_REST_OF_LINE)
    })

    it('pastes nothing when every target column is read-only', async () => {
      const onCellClipboardEdit = vi.fn(async () => true)
      renderBlock(blockSource(new Set([0])), {
        columns: blockColumns.map((column) => ({ ...column, editable: false })),
        editableColumnKeys: new Set(),
        onCellClipboardEdit: onCellClipboardEdit,
      })
      await act(async () => {
        gridProps().onPaste([0, 0], [clipboard[0]])
      })
      expect(onCellClipboardEdit).not.toHaveBeenCalled()
    })

    it('pastes into enum and SET cells of the line through their cell renderers', async () => {
      const onCellValueChange = vi.fn()
      const source = blockSource(new Set())
      renderBlock(source, {
        columns: [
          blockColumns[0],
          { ...blockColumns[1], editorType: 'enum', enumValues: ['q1', 'other'] },
          { ...blockColumns[2], editorType: 'set', setValues: ['r1', 'x'] },
        ],
        onCellValueChange: onCellValueChange,
        onCellClipboardEdit: vi.fn(async () => true),
      })
      await act(async () => {
        gridProps().onPaste(LIST_CELL_PASTE_TARGET, [clipboard[0]])
      })
      expect(onCellValueChange.mock.calls).toEqual(LIST_CELL_PASTED_VALUES)
    })

    it('does not fetch a paste target in read-only mode', () => {
      const source = blockSource(new Set())
      renderBlock(source, { isEditMode: false })
      expect(gridProps().onPaste(READ_ONLY_PASTE_TARGET, clipboard)).toBe(false)
      expect(source.readRange).not.toHaveBeenCalled()
    })
  })
})
