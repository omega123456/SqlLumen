import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expectToast } from '../../../../ipc-mock'
import { requireDefined } from '../../../../helpers/assertion-utils'
import { useToastStore } from '../../../../../stores/toast-store'
import {
  FIRST_THREE_ROWS_RANGE,
  FIRST_THREE_ROW_INDICES,
  MULTI_CHUNK_ROW_COUNT,
  SMALL_ROW_COUNT,
  THREE_ROW_HEIGHT,
  TWO_ROW_HEIGHT,
  UNLOADED_PASTE_FETCH_RANGE,
  UNLOADED_PASTE_ROW,
  UNLOADED_PASTE_TARGET,
  WINDOWED_ROW_COUNT,
} from './CanvasBaseGridView.fixtures'
import {
  installGlideDataGridStub,
  fakeSource,
  fakeRowActions,
  gridProps,
  rangeSelection,
  keyEvent,
  setUpWindowedGridTest,
  cleanUpWindowedGridTest,
  renderWindowed,
  setSelection,
} from './test-helpers'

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

  describe('CanvasBaseGridView — actions over unloaded rows', () => {
    it('Cmd/Ctrl+C fetches unloaded rows first and writes the clipboard through the helper', async () => {
      const user = userEvent.setup()
      const writeText = vi.spyOn(navigator.clipboard, 'writeText')
      const source = fakeSource(WINDOWED_ROW_COUNT, new Set([0]))
      const { actions } = fakeRowActions(false)
      renderWindowed(source, { rowActions: actions })
      void user
      await setSelection(rangeSelection(0, THREE_ROW_HEIGHT))

      const event = keyEvent('c', { metaKey: true })
      await act(async () => {
        gridProps().onKeyDown(event)
      })

      expect(event.preventDefault).toHaveBeenCalled()
      expect(source.readRange).toHaveBeenCalledWith(FIRST_THREE_ROWS_RANGE, expect.anything())
      expect(actions.begin).toHaveBeenCalledWith('Copying', THREE_ROW_HEIGHT, undefined)
      expect(writeText).toHaveBeenCalledWith('row 0\nrow 1\nrow 2')
      // Under 1 s: no success toast.
      expect(useToastStore.getState().toasts).toEqual([])
    })

    it('copies loaded rows directly without fetching or progress', async () => {
      const user = userEvent.setup()
      const writeText = vi.spyOn(navigator.clipboard, 'writeText')
      const source = fakeSource(SMALL_ROW_COUNT, new Set([0, 1]))
      const { actions } = fakeRowActions()
      renderWindowed(source, { rowActions: actions })
      void user
      await setSelection(rangeSelection(0, TWO_ROW_HEIGHT))
      await act(async () => {
        gridProps().onKeyDown(keyEvent('c', { ctrlKey: true }))
      })
      expect(source.readRange).not.toHaveBeenCalled()
      expect(actions.begin).not.toHaveBeenCalled()
      expect(writeText).toHaveBeenCalledWith('row 0\nrow 1')
    })

    it('offers cancel for multi-chunk fetches and shows the success toast once progress was visible', async () => {
      const user = userEvent.setup()
      vi.spyOn(navigator.clipboard, 'writeText')
      const source = fakeSource(MULTI_CHUNK_ROW_COUNT, new Set())
      const { actions } = fakeRowActions(true)
      renderWindowed(source, { rowActions: actions })
      void user
      await setSelection(rangeSelection(0, MULTI_CHUNK_ROW_COUNT))
      await act(async () => {
        gridProps().onKeyDown(keyEvent('c', { metaKey: true }))
      })
      expect(actions.begin).toHaveBeenCalledWith(
        'Copying',
        MULTI_CHUNK_ROW_COUNT,
        expect.any(Function)
      )
      await expectToast('success', '12,340 rows copied to clipboard.')
    })

    it('cancelling (Escape or the toolbar Cancel) aborts without writing', async () => {
      const user = userEvent.setup()
      const writeText = vi.spyOn(navigator.clipboard, 'writeText')
      let release: (() => void) | undefined
      const source = fakeSource(
        MULTI_CHUNK_ROW_COUNT,
        new Set(),
        (range) =>
          new Promise((resolve) => {
            release = () =>
              resolve(Array.from({ length: range[1] - range[0] }, () => ({ name: 'x' })))
          })
      )
      const { actions } = fakeRowActions(true)
      renderWindowed(source, { rowActions: actions })
      void user
      await setSelection(rangeSelection(0, MULTI_CHUNK_ROW_COUNT))
      act(() => {
        gridProps().onKeyDown(keyEvent('c', { metaKey: true }))
      })
      // A second action while one is pending is ignored.
      act(() => {
        gridProps().onKeyDown(keyEvent('x', { metaKey: true }))
      })
      expect(actions.begin).toHaveBeenCalledExactlyOnceWith(
        'Copying',
        MULTI_CHUNK_ROW_COUNT,
        expect.any(Function)
      )

      const escape = keyEvent('Escape')
      act(() => {
        gridProps().onKeyDown(escape)
      })
      expect(escape.preventDefault).toHaveBeenCalled()
      await act(async () => {
        release?.()
      })
      expect(writeText).not.toHaveBeenCalled()
      expect(useToastStore.getState().toasts).toEqual([])
    })

    it('shows the wireframe 8 toast when the fetch fails, and routes expiry without a toast', async () => {
      const source = fakeSource(WINDOWED_ROW_COUNT, new Set(), async () => {
        throw new Error('offline')
      })
      const { actions } = fakeRowActions()
      renderWindowed(source, { rowActions: actions })
      await setSelection(rangeSelection(0, THREE_ROW_HEIGHT))
      await act(async () => {
        gridProps().onKeyDown(keyEvent('c', { metaKey: true }))
      })
      await expectToast('error', "Couldn't load all selected rows. Nothing was copied. Try again.")

      useToastStore.setState({ toasts: [] })
      const expired = fakeSource(WINDOWED_ROW_COUNT, new Set(), async () => {
        throw new Error('results_expired: gone')
      })
      const second = fakeRowActions()
      renderWindowed(expired, { rowActions: second.actions })
      await setSelection(rangeSelection(0, THREE_ROW_HEIGHT))
      await act(async () => {
        gridProps().onKeyDown(keyEvent('c', { metaKey: true }))
      })
      expect(second.actions.onExpired).toHaveBeenCalled()
      expect(useToastStore.getState().toasts).toEqual([])
    })

    it('shows Copy failed when the clipboard write fails', async () => {
      const user = userEvent.setup()
      vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('denied'))
      renderWindowed(fakeSource(SMALL_ROW_COUNT, new Set([0])))
      void user
      await setSelection(rangeSelection(0, 1))
      await act(async () => {
        gridProps().onKeyDown(keyEvent('c', { metaKey: true }))
      })
      await expectToast('error', 'Copy failed')
      await expectToast('error', "Couldn't load all selected rows. Nothing was copied. Try again.")
    })

    it('shows Cut failed when the clipboard write fails, and keeps the cells', async () => {
      const user = userEvent.setup()
      vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('denied'))
      const onCellValueChange = vi.fn()
      renderWindowed(fakeSource(SMALL_ROW_COUNT, new Set([0])), { onCellValueChange })
      void user
      await setSelection(rangeSelection(0, 1))
      await act(async () => {
        gridProps().onKeyDown(keyEvent('x', { metaKey: true }))
      })
      await expectToast('error', 'Cut failed')
      await expectToast('error', "Couldn't load all selected rows. Nothing was cut. Try again.")
      expect(onCellValueChange).not.toHaveBeenCalled()
    })

    it('Cut copies then clears; on a failed fetch it keeps the cells', async () => {
      const user = userEvent.setup()
      vi.spyOn(navigator.clipboard, 'writeText')
      const onCellValueChange = vi.fn()
      renderWindowed(fakeSource(WINDOWED_ROW_COUNT, new Set([0])), { onCellValueChange })
      void user
      await setSelection(rangeSelection(0, TWO_ROW_HEIGHT))
      await act(async () => {
        gridProps().onKeyDown(keyEvent('x', { metaKey: true }))
      })
      expect(onCellValueChange.mock.calls).toEqual([
        [0, 'name', null],
        [1, 'name', null],
      ])

      onCellValueChange.mockClear()
      renderWindowed(
        fakeSource(WINDOWED_ROW_COUNT, new Set(), async () => {
          throw new Error('offline')
        }),
        { onCellValueChange }
      )
      await setSelection(rangeSelection(0, TWO_ROW_HEIGHT))
      await act(async () => {
        gridProps().onKeyDown(keyEvent('x', { metaKey: true }))
      })
      expect(onCellValueChange).not.toHaveBeenCalled()
      await expectToast('error', "Couldn't load all selected rows. Nothing was cut. Try again.")
    })

    it('the Delete-key clear fetches unloaded rows, then clears every selected row', async () => {
      const onCellValueChange = vi.fn()
      const source = fakeSource(WINDOWED_ROW_COUNT, new Set([0]))
      renderWindowed(source, { onCellValueChange })
      let result = true
      await act(async () => {
        result = gridProps().onDelete(rangeSelection(0, THREE_ROW_HEIGHT))
      })
      expect(result).toBe(false)
      expect(source.readRange).toHaveBeenCalledWith(FIRST_THREE_ROWS_RANGE, expect.anything())
      expect(onCellValueChange.mock.calls.map((call) => call[0])).toEqual(FIRST_THREE_ROW_INDICES)
    })

    it('does not fetch for a clear in read-only mode', () => {
      const source = fakeSource(WINDOWED_ROW_COUNT, new Set())
      renderWindowed(source, { isEditMode: false })
      expect(gridProps().onDelete(rangeSelection(0, THREE_ROW_HEIGHT))).toBe(false)
      expect(source.readRange).not.toHaveBeenCalled()
    })

    it('pastes into an unloaded target row after fetching it (Glide must not apply its own paste)', async () => {
      const onCellClipboardEdit = vi.fn(async () => true)
      const source = fakeSource(WINDOWED_ROW_COUNT, new Set([0]))
      renderWindowed(source, { onCellClipboardEdit })
      let handled = true
      await act(async () => {
        handled = gridProps().onPaste(UNLOADED_PASTE_TARGET, [['pasted']])
      })
      expect(handled).toBe(false)
      expect(source.readRange).toHaveBeenCalledWith(UNLOADED_PASTE_FETCH_RANGE, expect.anything())
      expect(onCellClipboardEdit).toHaveBeenCalledWith({
        rowIdx: UNLOADED_PASTE_ROW,
        rowData: { name: `row ${UNLOADED_PASTE_ROW}` },
        columnKey: 'name',
        action: 'paste',
        text: 'pasted',
      })

      // A loaded target is pasted without a fetch, and never by Glide itself.
      onCellClipboardEdit.mockClear()
      await act(async () => {
        handled = gridProps().onPaste([0, 0], [['here']])
      })
      expect(handled).toBe(false)
      expect(source.readRange.mock.calls).toEqual([[UNLOADED_PASTE_FETCH_RANGE, expect.anything()]])
      expect(onCellClipboardEdit).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ rowIdx: 0, text: 'here' })
      )
    })

    it('shows Paste failed when the target row cannot be loaded', async () => {
      const source = fakeSource(WINDOWED_ROW_COUNT, new Set(), async () => {
        throw new Error('offline')
      })
      renderWindowed(source, { onCellClipboardEdit: vi.fn() })
      await act(async () => {
        gridProps().onPaste(UNLOADED_PASTE_TARGET, [['pasted']])
      })
      await expectToast('error', "Couldn't load all target rows. Nothing was pasted. Try again.")
    })

    it('context-menu Copy, Cut and Paste use the clipboard helpers', async () => {
      const user = userEvent.setup()
      const writeText = vi.spyOn(navigator.clipboard, 'writeText')
      vi.spyOn(navigator.clipboard, 'readText').mockResolvedValue('from clipboard')
      const onCellClipboardEdit = vi.fn(async () => true)
      renderWindowed(fakeSource(SMALL_ROW_COUNT, new Set([0, 1])), {
        onCellClipboardEdit: onCellClipboardEdit,
        testId: 'wgrid',
      })
      await setSelection(rangeSelection(1, 1))

      fireEvent.contextMenu(
        requireDefined(screen.getByTestId('glide').parentElement, 'glide container')
      )
      await user.click(screen.getByRole('menuitem', { name: 'Copy' }))
      expect(writeText).toHaveBeenCalledWith('row 1')

      fireEvent.contextMenu(
        requireDefined(screen.getByTestId('glide').parentElement, 'glide container')
      )
      await user.click(screen.getByRole('menuitem', { name: 'Paste' }))
      expect(onCellClipboardEdit).toHaveBeenCalledWith(
        expect.objectContaining({ rowIdx: 1, text: 'from clipboard' })
      )
    })

    it('shows Paste failed when the clipboard cannot be read', async () => {
      const user = userEvent.setup()
      vi.spyOn(navigator.clipboard, 'readText').mockRejectedValueOnce(new Error('denied'))
      renderWindowed(fakeSource(SMALL_ROW_COUNT, new Set([0])), { onCellClipboardEdit: vi.fn() })
      await setSelection(rangeSelection(0, 1))
      fireEvent.contextMenu(
        requireDefined(screen.getByTestId('glide').parentElement, 'glide container')
      )
      await user.click(screen.getByRole('menuitem', { name: 'Paste' }))
      await expectToast('error', 'Paste failed')
      await expectToast('error', "Couldn't load all target rows. Nothing was pasted. Try again.")
    })
  })
})
