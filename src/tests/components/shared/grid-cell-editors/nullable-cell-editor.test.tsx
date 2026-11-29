import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NullableCellEditor } from '../../../../components/shared/grid-cell-editors'
import type { CellEditorBaseProps } from '../../../../components/shared/grid-cell-editors'
import { FkLookupProvider } from '../../../../components/shared/fk-lookup-context'
import { TEST_TAB_ID } from '../../../helpers/test-constants'
import { gridCellInput, makeEditorProps, nullToggleButton } from './test-helpers'

describe('NullableCellEditor — store syncing', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('calls updateCellValue on the props when the user types', () => {
    const props = makeEditorProps()
    render(<NullableCellEditor {...props} />)

    const input = gridCellInput()
    expect(input).toBeTruthy()

    fireEvent.change(input, { target: { value: 'Updated' } })

    expect(props.updateCellValue).toHaveBeenCalledWith(TEST_TAB_ID, 'col_1', 'Updated')
  })

  it('calls syncCellValue on the props when the user types', () => {
    const props = makeEditorProps()
    render(<NullableCellEditor {...props} />)

    const input = gridCellInput()
    fireEvent.change(input, { target: { value: 'Updated' } })

    expect(props.syncCellValue).toHaveBeenCalledWith(TEST_TAB_ID, {
      rowData: expect.any(Object),
      column: 'col_1',
      value: 'Updated',
    })
  })

  it('calls onRowChange when the user types (shared grid preview)', () => {
    const props = makeEditorProps()
    render(<NullableCellEditor {...props} />)

    const input = gridCellInput()
    fireEvent.change(input, { target: { value: 'Updated' } })

    expect(props.onRowChange).toHaveBeenCalledWith({ col_0: 1, col_1: 'Updated' })
  })

  it('calls syncCellValue when toggling NULL on', () => {
    const props = makeEditorProps()
    render(<NullableCellEditor {...props} />)

    const nullBtn = nullToggleButton()
    fireEvent.click(nullBtn)

    expect(props.syncCellValue).toHaveBeenCalledWith(TEST_TAB_ID, {
      rowData: expect.any(Object),
      column: 'col_1',
      value: null,
    })
  })

  it('starts in NULL mode and typing leaves NULL mode automatically', async () => {
    const user = userEvent.setup()
    const props = makeEditorProps({ row: { col_0: 1, col_1: null } })
    render(<NullableCellEditor {...props} />)

    const input = gridCellInput()
    const nullBtn = nullToggleButton()

    expect(nullBtn).toHaveAttribute('data-active')
    expect(input).toHaveValue('')

    await user.type(input, 'Updated')

    expect(nullBtn).not.toHaveAttribute('data-active')
    expect(input).toHaveValue('Updated')
    expect(props.onRowChange).toHaveBeenLastCalledWith({ col_0: 1, col_1: 'Updated' })
  })

  it('clears entered text when re-enabling NULL', async () => {
    const user = userEvent.setup()
    const props = makeEditorProps({ row: { col_0: 1, col_1: null } })
    render(<NullableCellEditor {...props} />)

    const input = gridCellInput()
    const nullBtn = nullToggleButton()

    await user.type(input, 'Updated')
    await user.click(nullBtn)

    expect(nullBtn).toHaveAttribute('data-active')
    expect(input).toHaveValue('')
    expect(props.onRowChange).toHaveBeenLastCalledWith({ col_0: 1, col_1: null })
  })

  it('calls onRowChange with null when toggling NULL on', () => {
    const props = makeEditorProps()
    render(<NullableCellEditor {...props} />)

    const nullBtn = nullToggleButton()
    fireEvent.click(nullBtn)

    expect(props.onRowChange).toHaveBeenCalledWith({ col_0: 1, col_1: null })
  })

  it('calls syncCellValue when toggling NULL off', () => {
    const props = makeEditorProps({ row: { col_0: 1, col_1: null } })
    render(<NullableCellEditor {...props} />)

    const nullBtn = nullToggleButton()
    fireEvent.click(nullBtn)

    expect(props.syncCellValue).toHaveBeenCalledWith(TEST_TAB_ID, {
      rowData: expect.any(Object),
      column: 'col_1',
      value: '',
    })
  })

  it('calls syncCellValue when Escape restores original value', () => {
    const props = makeEditorProps()
    render(<NullableCellEditor {...props} />)

    const input = gridCellInput()
    fireEvent.change(input, { target: { value: 'Changed' } })
    vi.clearAllMocks()

    fireEvent.keyDown(input, { key: 'Escape' })

    expect(props.syncCellValue).toHaveBeenCalledWith(TEST_TAB_ID, {
      rowData: expect.any(Object),
      column: 'col_1',
      value: 'original',
    })
  })

  it('uses the typing-activation restore value when Escape cancels a seeded edit', () => {
    const props = makeEditorProps({
      row: { col_0: 1, col_1: 'N' },
      initialInputValue: 'N',
      cancelRestoreValue: 'Original Value',
      selectAllOnFocus: false,
    })
    render(<NullableCellEditor {...props} />)

    const input = gridCellInput()
    expect(input).toHaveValue('N')
    fireEvent.change(input, { target: { value: 'New Value' } })
    vi.clearAllMocks()

    fireEvent.keyDown(input, { key: 'Escape' })

    expect(props.syncCellValue).toHaveBeenCalledWith(TEST_TAB_ID, {
      rowData: expect.any(Object),
      column: 'col_1',
      value: 'Original Value',
    })
    expect(props.onRowChange).toHaveBeenCalledWith({ col_0: 1, col_1: 'Original Value' }, false)
    expect(props.onClose).toHaveBeenCalledWith(false, false)

    fireEvent.blur(input)

    expect(props.onClose).not.toHaveBeenCalledWith(true, false)
  })

  it('calls onClose(false, false) on Escape', () => {
    const props = makeEditorProps()
    render(<NullableCellEditor {...props} />)

    const input = gridCellInput()
    fireEvent.keyDown(input, { key: 'Escape' })

    expect(props.onClose).toHaveBeenCalledWith(false, false)
  })

  it('calls onRowChange with commit=true on Tab', () => {
    const props = makeEditorProps()
    render(<NullableCellEditor {...props} />)

    const input = gridCellInput()
    fireEvent.keyDown(input, { key: 'Tab' })

    expect(props.onRowChange).toHaveBeenCalledWith({ col_0: 1, col_1: 'original' }, true)
  })

  it('calls onRowChange with commit=true on Enter', () => {
    const props = makeEditorProps()
    render(<NullableCellEditor {...props} />)

    const input = gridCellInput()
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(props.onRowChange).toHaveBeenCalledWith({ col_0: 1, col_1: 'original' }, true)
  })

  it('does NOT call updateCellValue or syncCellValue when tabId is falsy (guard behaviour)', () => {
    const props = makeEditorProps({ tabId: '' })
    render(<NullableCellEditor {...props} />)

    const input = gridCellInput()
    fireEvent.change(input, { target: { value: 'Changed' } })

    expect(props.updateCellValue).not.toHaveBeenCalled()
    expect(props.syncCellValue).not.toHaveBeenCalled()
  })

  it('calls onClose(true, false) on blur to outside', () => {
    const props = makeEditorProps()
    render(<NullableCellEditor {...props} />)

    const input = gridCellInput()
    fireEvent.blur(input, { relatedTarget: null })

    expect(props.onClose).toHaveBeenCalledWith(true, false)
  })

  it('shows the FK trigger next to the text input', () => {
    const props = makeEditorProps({
      foreignKey: {
        columnName: 'col_1',
        referencedDatabase: 'app',
        referencedTable: 'people',
        referencedColumn: 'id',
        constraintName: 'fk_people',
      },
    })
    render(
      <FkLookupProvider onFkLookup={vi.fn()}>
        <NullableCellEditor {...props} />
      </FkLookupProvider>
    )

    expect(document.querySelector('input[data-variant="gridCell"]')).toBeTruthy()
    expect(screen.getByTestId('fk-lookup-trigger')).toBeInTheDocument()
  })

  it('closes the overlay before requesting FK lookup via the trigger button', async () => {
    const user = userEvent.setup()
    const onFkLookup = vi.fn()
    const onClose = vi.fn<CellEditorBaseProps['onClose']>()
    const props = makeEditorProps({
      onClose: onClose,
      foreignKey: {
        columnName: 'col_1',
        referencedDatabase: 'app',
        referencedTable: 'people',
        referencedColumn: 'id',
        constraintName: 'fk_people',
      },
    })
    render(
      <FkLookupProvider onFkLookup={onFkLookup}>
        <NullableCellEditor {...props} />
      </FkLookupProvider>
    )

    await user.click(screen.getByTestId('fk-lookup-trigger'))

    expect(onClose).toHaveBeenCalledWith(true, false)
    expect(onFkLookup).toHaveBeenCalledWith(expect.objectContaining({ source: 'editor-trigger' }))
    const closeOrder = onClose.mock.invocationCallOrder[0]
    const lookupOrder = onFkLookup.mock.invocationCallOrder[0]
    expect(closeOrder).toBeLessThan(lookupOrder)
  })

  it('closes the overlay before requesting FK lookup via F4', () => {
    const onFkLookup = vi.fn()
    const props = makeEditorProps({
      foreignKey: {
        columnName: 'col_1',
        referencedDatabase: 'app',
        referencedTable: 'people',
        referencedColumn: 'id',
        constraintName: 'fk_people',
      },
    })
    render(
      <FkLookupProvider onFkLookup={onFkLookup}>
        <NullableCellEditor {...props} />
      </FkLookupProvider>
    )

    const input = gridCellInput()
    fireEvent.keyDown(input, { key: 'F4' })

    expect(props.onClose).toHaveBeenCalledWith(true, false)
    expect(onFkLookup).toHaveBeenCalledWith(expect.objectContaining({ source: 'keyboard' }))
  })
})
