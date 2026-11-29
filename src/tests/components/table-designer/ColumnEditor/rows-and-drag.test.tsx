import { act, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { ColumnEditor } from '../../../../components/table-designer/ColumnEditor'
import { TEST_TAB_ID } from '../../../helpers/test-constants'
import {
  columnNames,
  makeTabState,
  seedStore,
  setUpColumnEditorTest,
  renderEditor,
} from './test-helpers'
import {
  GRAB_Y,
  DRAG_Y,
  PAST_LAST_ROW_Y,
  PAST_NEXT_ROW_MIDDLE_Y,
  INPUT_PRESS_MOVE_Y,
  SMALL_MOVE_Y,
} from './test-constants'

describe('ColumnEditor', () => {
  beforeEach(() => {
    setUpColumnEditorTest()
  })

  it('renders columns from store', () => {
    renderEditor()

    expect(screen.getByDisplayValue('id')).toBeInTheDocument()
    expect(screen.getByDisplayValue('email')).toBeInTheDocument()
  })

  it('keeps hook order stable when the designer tab state appears after first render', async () => {
    render(<ColumnEditor tabId={TEST_TAB_ID} />)

    await act(async () => {
      seedStore()
    })

    expect(screen.getByTestId('column-editor')).toBeInTheDocument()
    expect(screen.getByDisplayValue('id')).toBeInTheDocument()
  })

  it('clicking Add Column calls store.addColumn', async () => {
    const { user, getTab } = renderEditor()

    await user.click(screen.getByTestId('column-editor-add'))

    expect(columnNames(getTab)).toEqual(['id', 'email', ''])
  })

  it('clicking delete button removes column', async () => {
    const { user, getTab } = renderEditor()

    await user.click(screen.getByTestId('column-delete-1'))

    expect(columnNames(getTab)).toEqual(['id'])
    expect(screen.queryByDisplayValue('email')).not.toBeInTheDocument()
  })

  describe('row drag', () => {
    // jsdom has no PointerEvent, so pointer fields must be set on the created event
    const pointer = (
      type: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel',
      target: HTMLElement,
      clientY: number
    ) => {
      const event = createEvent[type](target)
      Object.defineProperties(event, {
        clientY: { value: clientY },
        button: { value: 0 },
        pointerId: { value: 1 },
      })
      fireEvent(target, event)
    }

    // jsdom has no layout: give the rows a 30px height
    const getRows = () => {
      const rows = [screen.getByTestId('column-row-0'), screen.getByTestId('column-row-1')]
      for (const row of rows) {
        Object.defineProperty(row, 'offsetHeight', { value: 30 })
      }
      return rows
    }

    it('the grabbed row follows the pointer while the others slide to open its slot', async () => {
      const { getTab } = renderEditor()
      const [row0, row1] = getRows()

      pointer('pointerDown', row0, GRAB_Y)
      pointer('pointerMove', row0, DRAG_Y)

      expect(row0.style.transform).toBe('translateY(16px)')
      await waitFor(() => expect(row1.style.transform).toBe('translateY(-30px)'))

      // Past the last row clamps to the last slot
      pointer('pointerMove', row0, PAST_LAST_ROW_Y)
      pointer('pointerUp', row0, PAST_LAST_ROW_Y)

      await waitFor(() => expect(columnNames(getTab)).toEqual(['email', 'id']))
      expect(screen.getByTestId('column-row-0').style.transform).toBe('')
      // The click that ends the drag must not select a row
      fireEvent.click(screen.getByTestId('column-row-1'))
      expect(screen.getByTestId('column-row-1')).not.toHaveAttribute('data-selected')
    })

    it('a cancelled drag puts the row back', async () => {
      const { getTab } = renderEditor()
      const [row0, row1] = getRows()

      pointer('pointerDown', row0, GRAB_Y)
      pointer('pointerMove', row0, PAST_NEXT_ROW_MIDDLE_Y)
      await waitFor(() => expect(row1.style.transform).not.toBe(''))
      pointer('pointerCancel', row0, PAST_NEXT_ROW_MIDDLE_Y)

      await waitFor(() => expect(row1.style.transform).toBe(''))
      expect(row0.style.transform).toBe('')
      expect(columnNames(getTab)).toEqual(['id', 'email'])
    })

    it('presses on inputs and small movements do not start a drag', async () => {
      const { getTab } = renderEditor()
      const [row0] = getRows()

      pointer('pointerDown', screen.getByTestId('column-name-0'), GRAB_Y)
      pointer('pointerMove', row0, INPUT_PRESS_MOVE_Y)
      expect(row0.style.transform).toBe('')

      pointer('pointerDown', row0, GRAB_Y)
      pointer('pointerMove', row0, SMALL_MOVE_Y)
      pointer('pointerUp', row0, SMALL_MOVE_Y)
      fireEvent.click(row0)

      expect(row0.style.transform).toBe('')
      expect(columnNames(getTab)).toEqual(['id', 'email'])
      await waitFor(() => expect(row0).toHaveAttribute('data-selected'))
    })
  })

  it('editing Name field updates store.updateColumn', async () => {
    const { user, getTab } = renderEditor()

    const input = screen.getByTestId('column-name-1')
    await user.clear(input)
    await user.type(input, 'email_address')

    expect(getTab()?.currentSchema.columns[1]?.name).toBe('email_address')
  })

  it('modified cell indicator shown on altered cell in alter mode', () => {
    renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          makeTabState().currentSchema.columns[0],
          {
            ...makeTabState().currentSchema.columns[1],
            comment: 'changed',
          },
        ],
      },
      isDirty: true,
    })

    expect(screen.getByTestId('cell-1-comment-modified')).toBeInTheDocument()
  })

  it('move up and move down buttons reorder the selected row', async () => {
    const { user, getTab } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          ...makeTabState().currentSchema.columns,
          {
            name: 'created_at',
            type: 'DATETIME',
            length: '',
            nullable: true,
            isPrimaryKey: false,
            isAutoIncrement: false,
            defaultValue: { tag: 'NO_DEFAULT' },
            comment: '',
            originalName: 'created_at',
          },
        ],
      },
    })

    await user.click(screen.getByTestId('column-row-2'))
    await user.click(screen.getByTestId('column-editor-move-up'))
    expect(getTab()?.currentSchema.columns[1]?.name).toBe('created_at')

    await user.click(screen.getByTestId('column-editor-move-down'))
    expect(getTab()?.currentSchema.columns[2]?.name).toBe('created_at')
  })

  it('ghost add row appends a column', async () => {
    const { user, getTab } = renderEditor()

    await user.click(screen.getByTestId('column-editor-ghost-add'))

    expect(columnNames(getTab)).toEqual(['id', 'email', ''])
  })
})
