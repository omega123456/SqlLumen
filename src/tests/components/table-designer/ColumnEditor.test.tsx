import { act, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { ColumnEditor } from '../../../components/table-designer/ColumnEditor'
import { useTableDesignerStore } from '../../../stores/table-designer-store'
import type { TableDesignerTabState } from '../../../stores/table-designer-store'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'

const GRAB_Y = 10
const DRAG_Y = 26
const PAST_LAST_ROW_Y = 500
const PAST_NEXT_ROW_MIDDLE_Y = 40
const INPUT_PRESS_MOVE_Y = 60
const SMALL_MOVE_Y = 12

function columnNames(getTab: () => TableDesignerTabState | undefined) {
  return getTab()?.currentSchema.columns.map((column) => column.name)
}

function makeTabState(overrides: Partial<TableDesignerTabState> = {}): TableDesignerTabState {
  return {
    connectionId: TEST_CONNECTION_ID,
    databaseName: 'app_db',
    objectName: 'users',
    mode: 'alter',
    originalSchema: {
      tableName: 'users',
      columns: [
        {
          name: 'id',
          type: 'INT',
          length: '11',
          nullable: false,
          isPrimaryKey: true,
          isAutoIncrement: true,
          defaultValue: { tag: 'NO_DEFAULT' },
          comment: '',
          originalName: 'id',
        },
        {
          name: 'email',
          type: 'VARCHAR',
          length: '255',
          nullable: true,
          isPrimaryKey: false,
          isAutoIncrement: false,
          defaultValue: { tag: 'NULL_DEFAULT' },
          comment: '',
          originalName: 'email',
        },
      ],
      indexes: [],
      foreignKeys: [],
      properties: {
        engine: 'InnoDB',
        charset: 'utf8mb4',
        collation: 'utf8mb4_unicode_ci',
        autoIncrement: null,
        rowFormat: 'DEFAULT',
        comment: '',
      },
    },
    currentSchema: {
      tableName: 'users',
      columns: [
        {
          name: 'id',
          type: 'INT',
          length: '11',
          nullable: false,
          isPrimaryKey: true,
          isAutoIncrement: true,
          defaultValue: { tag: 'NO_DEFAULT' },
          comment: '',
          originalName: 'id',
        },
        {
          name: 'email',
          type: 'VARCHAR',
          length: '255',
          nullable: true,
          isPrimaryKey: false,
          isAutoIncrement: false,
          defaultValue: { tag: 'NULL_DEFAULT' },
          comment: '',
          originalName: 'email',
        },
      ],
      indexes: [],
      foreignKeys: [],
      properties: {
        engine: 'InnoDB',
        charset: 'utf8mb4',
        collation: 'utf8mb4_unicode_ci',
        autoIncrement: null,
        rowFormat: 'DEFAULT',
        comment: '',
      },
    },
    isDirty: false,
    isLoading: false,
    loadError: null,
    ddl: '',
    ddlWarnings: [],
    isDdlLoading: false,
    ddlError: null,
    validationErrors: {},
    pendingNavigationAction: null,
    selectedSubTab: 'columns',
    ...overrides,
  }
}

function seedStore(overrides: Partial<TableDesignerTabState> = {}) {
  useTableDesignerStore.setState({
    tabs: {
      [TEST_TAB_ID]: makeTabState(overrides),
    },
  })
}

describe('ColumnEditor', () => {
  beforeEach(() => {
    useTableDesignerStore.getState().cleanupTab(TEST_TAB_ID)
    useTableDesignerStore.setState({ tabs: {} })
  })

  function renderEditor(overrides: Partial<TableDesignerTabState> = {}) {
    const user = userEvent.setup()
    seedStore(overrides)
    render(<ColumnEditor tabId={TEST_TAB_ID} />)
    return {
      user: user,
      getTab: () => useTableDesignerStore.getState().tabs[TEST_TAB_ID],
    }
  }

  const openDefaultModePicker = async (user: UserEvent, row: number) => {
    await user.click(screen.getByTestId(`column-default-mode-${row}`))
    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'No default' })).toBeInTheDocument()
    )
  }

  const selectDefaultMode = async (user: UserEvent, row: number, modeName: string) => {
    await openDefaultModePicker(user, row)
    await user.click(screen.getByRole('option', { name: modeName }))
  }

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

  it('changing the type dropdown updates the column type in store', async () => {
    const { user, getTab } = renderEditor()

    await user.click(screen.getByTestId('column-type-1'))
    await user.click(screen.getByRole('option', { name: 'TEXT' }))

    expect(getTab()?.currentSchema.columns[1]?.type).toBe('TEXT')
  })

  it('changing type clears an existing type modifier', async () => {
    const { user, getTab } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          makeTabState().currentSchema.columns[0],
          {
            ...makeTabState().currentSchema.columns[1],
            type: 'INT',
            typeModifier: 'UNSIGNED',
          },
        ],
      },
    })

    await user.click(screen.getByTestId('column-type-1'))
    await user.click(screen.getByRole('option', { name: 'VARCHAR' }))

    expect(getTab()?.currentSchema.columns[1]?.type).toBe('VARCHAR')
    expect(getTab()?.currentSchema.columns[1]?.typeModifier).toBe('')
  })

  it('changing a new column type to TINYINT resets length to the type default and enables signedness', async () => {
    const { user } = renderEditor()

    await user.click(screen.getByTestId('column-editor-add'))

    await user.click(screen.getByTestId('column-type-2'))
    await user.click(screen.getByRole('option', { name: 'TINYINT' }))

    expect(screen.getByTestId('column-length-2')).toHaveValue('4')
    expect(screen.getByTestId('column-signedness-2')).toBeEnabled()
    expect(screen.getByTestId('column-signedness-2')).toHaveTextContent('Signed')
  })

  it('signedness toggles preserve non-signed modifiers like ZEROFILL', async () => {
    const { user, getTab } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          {
            ...makeTabState().currentSchema.columns[0],
            type: 'INT',
            typeModifier: 'UNSIGNED ZEROFILL',
          },
          makeTabState().currentSchema.columns[1],
        ],
      },
      originalSchema: {
        ...makeTabState().originalSchema!,
        columns: [
          {
            ...makeTabState().originalSchema!.columns[0],
            type: 'INT',
            typeModifier: 'UNSIGNED ZEROFILL',
          },
          makeTabState().originalSchema!.columns[1],
        ],
      },
    })

    await user.click(screen.getByTestId('column-signedness-0'))
    await user.click(screen.getByRole('option', { name: 'Signed' }))
    expect(getTab()?.currentSchema.columns[0]?.typeModifier).toBe('ZEROFILL')

    await user.click(screen.getByTestId('column-signedness-0'))
    await user.click(screen.getByRole('option', { name: 'Unsigned' }))
    expect(getTab()?.currentSchema.columns[0]?.typeModifier).toBe('UNSIGNED ZEROFILL')
  })

  it('signedness dropdown shows unsigned for composite modifiers and Escape restores the full modifier', async () => {
    const { user, getTab } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          {
            ...makeTabState().currentSchema.columns[0],
            type: 'INT',
            typeModifier: 'UNSIGNED ZEROFILL',
          },
          makeTabState().currentSchema.columns[1],
        ],
      },
      originalSchema: {
        ...makeTabState().originalSchema!,
        columns: [
          {
            ...makeTabState().originalSchema!.columns[0],
            type: 'INT',
            typeModifier: 'UNSIGNED ZEROFILL',
          },
          makeTabState().originalSchema!.columns[1],
        ],
      },
    })

    const signedness = screen.getByTestId('column-signedness-0')
    expect(signedness).toHaveTextContent('Unsigned')

    await user.click(signedness)
    await user.click(screen.getByRole('option', { name: 'Signed' }))
    expect(getTab()?.currentSchema.columns[0]?.typeModifier).toBe('ZEROFILL')

    await user.keyboard('{Escape}')
    expect(getTab()?.currentSchema.columns[0]?.typeModifier).toBe('UNSIGNED ZEROFILL')
    expect(screen.getByTestId('column-signedness-0')).toHaveTextContent('Unsigned')
  })

  it('re-selecting the same type preserves non-signed modifiers like BINARY', async () => {
    const { user, getTab } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          {
            ...makeTabState().currentSchema.columns[0],
            type: 'CHAR',
            length: '36',
            typeModifier: 'BINARY',
          },
          makeTabState().currentSchema.columns[1],
        ],
      },
      originalSchema: {
        ...makeTabState().originalSchema!,
        columns: [
          {
            ...makeTabState().originalSchema!.columns[0],
            type: 'CHAR',
            length: '36',
            typeModifier: 'BINARY',
          },
          makeTabState().originalSchema!.columns[1],
        ],
      },
    })

    await user.click(screen.getByTestId('column-type-0'))
    await user.click(screen.getByRole('option', { name: 'CHAR' }))

    expect(getTab()?.currentSchema.columns[0]?.typeModifier).toBe('BINARY')
  })

  it('length input clamps values to the selected type maximum', async () => {
    const { user, getTab } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          {
            ...makeTabState().currentSchema.columns[0],
            type: 'TINYINT',
            length: '4',
          },
          makeTabState().currentSchema.columns[1],
        ],
      },
    })

    const lengthInput = screen.getByTestId('column-length-0')
    await user.clear(lengthInput)
    await user.type(lengthInput, '255')

    expect(lengthInput).toHaveValue('4')
    expect(getTab()?.currentSchema.columns[0]).toMatchObject({ length: '4' })
  })

  it('signedness is type-aware, can be toggled for numeric types, and clears for non-numeric types', async () => {
    const { user, getTab } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          {
            ...makeTabState().currentSchema.columns[0],
            type: 'INT',
            typeModifier: '',
          },
          makeTabState().currentSchema.columns[1],
        ],
      },
    })

    const signednessSelect = screen.getByTestId('column-signedness-0')
    expect(signednessSelect).toBeEnabled()

    await user.click(signednessSelect)
    await user.click(screen.getByRole('option', { name: 'Unsigned' }))
    expect(getTab()?.currentSchema.columns[0]?.typeModifier).toBe('UNSIGNED')

    await user.click(screen.getByTestId('column-type-0'))
    await user.click(screen.getByRole('option', { name: 'VARCHAR' }))

    expect(screen.getByTestId('column-signedness-0')).toBeDisabled()
    expect(screen.getByTestId('column-signedness-0')).toHaveTextContent('Signed')
    expect(getTab()?.currentSchema.columns[0]?.typeModifier).toBe('')
  })

  it('re-selecting the same type preserves an existing type modifier', async () => {
    const { user, getTab } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          makeTabState().currentSchema.columns[0],
          {
            ...makeTabState().currentSchema.columns[1],
            type: 'INT',
            typeModifier: 'UNSIGNED',
          },
        ],
      },
    })

    await user.click(screen.getByTestId('column-type-1'))
    await user.click(screen.getByRole('option', { name: 'INT' }))

    expect(getTab()?.currentSchema.columns[1]?.type).toBe('INT')
    expect(getTab()?.currentSchema.columns[1]?.typeModifier).toBe('UNSIGNED')
  })

  it('Length field disabled for types in TYPES_WITHOUT_LENGTH', () => {
    renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          makeTabState().currentSchema.columns[0],
          {
            ...makeTabState().currentSchema.columns[1],
            type: 'TEXT',
          },
        ],
      },
    })

    expect(screen.getByTestId('column-length-1')).toBeDisabled()
  })

  it('Length field enabled for VARCHAR', () => {
    renderEditor()

    expect(screen.getByTestId('column-length-1')).not.toBeDisabled()
  })

  it('marks the Name cell invalid when a validation error exists', () => {
    renderEditor({
      validationErrors: {
        'columns.1.name': 'Duplicate column name',
      },
    })

    expect(screen.getByTestId('column-name-1')).toHaveAttribute('aria-invalid', 'true')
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

  it('checking PK also clears nullable and unchecking PK clears auto increment', async () => {
    const { user, getTab } = renderEditor()

    await user.click(screen.getByTestId('column-pk-1'))
    expect(getTab()?.currentSchema.columns[1]?.nullable).toBe(false)

    await act(async () => {
      useTableDesignerStore
        .getState()
        .updateColumn(TEST_TAB_ID, { index: 1, field: 'isAutoIncrement', value: true })
    })
    expect(getTab()?.currentSchema.columns[1]?.isAutoIncrement).toBe(true)

    await user.click(screen.getByTestId('column-pk-1'))
    expect(getTab()?.currentSchema.columns[1]?.isAutoIncrement).toBe(false)
  })

  it('default value dropdown updates to NULL and custom value', async () => {
    const { user, getTab } = renderEditor()

    // Select NULL from the default value dropdown. Use findByRole (async) to
    // wait for the Dropdown portal to commit its option buttons to the DOM —
    // synchronous getByRole can race the portal render under full-suite load.
    await user.click(screen.getByTestId('column-default-0'))
    await user.click(await screen.findByRole('option', { name: 'NULL' }))
    expect(getTab()?.currentSchema.columns[0]?.defaultValue).toEqual({
      tag: 'NULL_DEFAULT',
    })

    // Select Custom from the default value dropdown
    await user.click(screen.getByTestId('column-default-0'))
    await user.click(await screen.findByRole('option', { name: 'Custom' }))
    const customInput = screen.getByTestId('column-default-input-0')
    fireEvent.change(customInput, { target: { value: '42' } })

    await waitFor(() => {
      expect(getTab()?.currentSchema.columns[0]?.defaultValue).toEqual({
        tag: 'LITERAL',
        value: '42',
      })
    })
  })

  it('custom default mode still allows switching back to No Default', async () => {
    const { user, getTab } = renderEditor()

    // Select Custom from dropdown
    await user.click(screen.getByTestId('column-default-0'))
    await user.click(screen.getByRole('option', { name: 'Custom' }))
    expect(screen.getByTestId('column-default-input-0')).toBeInTheDocument()

    // Type into the custom input
    await user.type(screen.getByTestId('column-default-input-0'), 'some_val')

    // Use mode override dropdown to switch back to No default
    await selectDefaultMode(user, 0, 'No default')

    expect(getTab()?.currentSchema.columns[0]?.defaultValue).toEqual({ tag: 'NO_DEFAULT' })
    expect(screen.queryByTestId('column-default-input-0')).not.toBeInTheDocument()
    expect(screen.getByTestId('column-default-0')).toBeInTheDocument()
  })

  it('ghost add row appends a column', async () => {
    const { user, getTab } = renderEditor()

    await user.click(screen.getByTestId('column-editor-ghost-add'))

    expect(columnNames(getTab)).toEqual(['id', 'email', ''])
  })

  it('Tab key on Name input focuses the Type input', async () => {
    const { user } = renderEditor()

    const nameInput = screen.getByTestId('column-name-0')
    await user.click(nameInput)
    await user.keyboard('{Tab}')

    await waitFor(() => {
      expect(screen.getByTestId('column-type-0')).toHaveFocus()
    })
  })

  it('Enter key on Name input blurs and moves to next row', async () => {
    const { user } = renderEditor()

    const nameInput = screen.getByTestId('column-name-0')
    await user.click(nameInput)
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(screen.getByTestId('column-name-1')).toHaveFocus()
    })
    expect(nameInput).not.toHaveFocus()
  })

  it('Escape key reverts uncommitted Name change', async () => {
    const { user, getTab } = renderEditor()

    const nameInput = screen.getByTestId('column-name-1')
    await user.click(nameInput)
    await user.clear(nameInput)
    await user.type(nameInput, 'temporary_name')

    expect(getTab()?.currentSchema.columns[1]?.name).toBe('temporary_name')

    await user.keyboard('{Escape}')

    await waitFor(() => {
      expect(getTab()?.currentSchema.columns[1]?.name).toBe('email')
    })
    expect(screen.getByTestId('column-name-1')).toHaveValue('email')
  })

  it('Shift-Tab on Type input focuses the previous Name input', async () => {
    const { user } = renderEditor()

    const typeInput = screen.getByTestId('column-type-0')
    await user.click(typeInput)
    await user.keyboard('{Shift>}{Tab}{/Shift}')

    await waitFor(() => {
      expect(screen.getByTestId('column-name-0')).toHaveFocus()
    })
  })

  it('Tab on last comment input adds a new row and focuses the new Name input', async () => {
    const { user, getTab } = renderEditor()

    const commentInput = screen.getByTestId('column-comment-1')
    await user.click(commentInput)
    await user.keyboard('{Tab}')

    await waitFor(() => {
      expect(columnNames(getTab)).toEqual(['id', 'email', ''])
      expect(screen.getByTestId('column-name-2')).toHaveFocus()
    })
  })

  it('Escape on comment input reverts uncommitted comment change', async () => {
    const { user } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          makeTabState().currentSchema.columns[0],
          {
            ...makeTabState().currentSchema.columns[1],
            comment: 'existing comment',
          },
        ],
      },
      originalSchema: {
        ...makeTabState().originalSchema!,
        columns: [
          makeTabState().originalSchema!.columns[0],
          {
            ...makeTabState().originalSchema!.columns[1],
            comment: 'existing comment',
          },
        ],
      },
    })

    const commentInput = screen.getByTestId('column-comment-1')
    await user.click(commentInput)
    await user.clear(commentInput)
    await user.type(commentInput, 'draft comment')
    await user.keyboard('{Escape}')

    await waitFor(() => {
      expect(screen.getByTestId('column-comment-1')).toHaveValue('existing comment')
    })
  })

  it('Tab skips disabled length input and focuses the Default dropdown', async () => {
    const { user } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          {
            ...makeTabState().currentSchema.columns[0],
            type: 'TEXT',
            length: '',
          },
          makeTabState().currentSchema.columns[1],
        ],
      },
    })

    const typeInput = screen.getByTestId('column-type-0')
    await user.click(typeInput)
    await user.keyboard('{Tab}')

    await waitFor(() => {
      expect(screen.getByTestId('column-default-0')).toHaveFocus()
    })
  })

  it('selecting Expression from the Dropdown transitions to input mode', async () => {
    const { user, getTab } = renderEditor()

    // Column 0 starts as NO_DEFAULT – select Expression
    await user.click(screen.getByTestId('column-default-0'))
    await user.click(screen.getByRole('option', { name: 'Expression' }))

    expect(screen.getByTestId('column-default-input-0')).toBeInTheDocument()
    expect(getTab()?.currentSchema.columns[0]?.defaultValue).toEqual({
      tag: 'EXPRESSION',
      value: '',
    })
  })

  it('switching from Expression to Custom preserves the entered value', async () => {
    const { user, getTab } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          {
            ...makeTabState().currentSchema.columns[0],
            defaultValue: { tag: 'EXPRESSION' as const, value: 'NOW()' },
          },
          makeTabState().currentSchema.columns[1],
        ],
      },
    })

    // Use mode override dropdown to switch to Custom
    await selectDefaultMode(user, 0, 'Custom')

    expect(getTab()?.currentSchema.columns[0]?.defaultValue).toEqual({
      tag: 'LITERAL',
      value: 'NOW()',
    })
  })

  it('switching from Custom back to No Default clears the value', async () => {
    const { user, getTab } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          {
            ...makeTabState().currentSchema.columns[0],
            defaultValue: { tag: 'LITERAL' as const, value: 'active' },
          },
          makeTabState().currentSchema.columns[1],
        ],
      },
    })

    // Use mode override dropdown to switch to No default
    await selectDefaultMode(user, 0, 'No default')

    expect(getTab()?.currentSchema.columns[0]?.defaultValue).toEqual({ tag: 'NO_DEFAULT' })
    expect(screen.queryByTestId('column-default-input-0')).not.toBeInTheDocument()
  })

  it('Escape in Custom input mode reverts to the DefaultValueModel captured at focus time', async () => {
    const { user, getTab } = renderEditor()

    // Column 0 starts as NO_DEFAULT – switch to Custom and type
    await user.click(screen.getByTestId('column-default-0'))
    await user.click(screen.getByRole('option', { name: 'Custom' }))

    const input = screen.getByTestId('column-default-input-0')
    await user.click(input)
    await user.type(input, 'draft_value')
    await waitFor(() => {
      expect(getTab()?.currentSchema.columns[0]?.defaultValue).toEqual({
        tag: 'LITERAL',
        value: 'draft_value',
      })
    })

    // Press Escape to revert
    await user.keyboard('{Escape}')

    await waitFor(() => {
      expect(getTab()?.currentSchema.columns[0]?.defaultValue).toEqual({ tag: 'NO_DEFAULT' })
    })
  })

  it('Alt+ArrowDown in the TextInput opens the mode Dropdown', async () => {
    const { user } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          {
            ...makeTabState().currentSchema.columns[0],
            defaultValue: { tag: 'LITERAL' as const, value: 'hello' },
          },
          makeTabState().currentSchema.columns[1],
        ],
      },
    })

    // Focus the text input and press Alt+ArrowDown
    await user.click(screen.getByTestId('column-default-input-0'))
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}')

    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'No default' })).toBeInTheDocument()
    })
  })

  it('clicking mode icon opens Dropdown, clicking away dismisses without changing value', async () => {
    const { user, getTab } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          {
            ...makeTabState().currentSchema.columns[0],
            defaultValue: { tag: 'LITERAL' as const, value: 'test' },
          },
          makeTabState().currentSchema.columns[1],
        ],
      },
    })

    // Open mode override dropdown
    await openDefaultModePicker(user, 0)

    // Click away to dismiss without selecting
    await user.click(document.body)

    await waitFor(() => {
      expect(screen.queryByRole('option', { name: 'No default' })).not.toBeInTheDocument()
    })

    // Store should be unchanged
    expect(getTab()?.currentSchema.columns[0]?.defaultValue).toEqual({
      tag: 'LITERAL',
      value: 'test',
    })
  })
})
