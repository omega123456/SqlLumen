import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { EnumCellEditor } from '../../../../components/shared/grid-cell-editors'
import type { CellEditorBaseProps } from '../../../../components/shared/grid-cell-editors'
import { FkLookupProvider } from '../../../../components/shared/fk-lookup-context'
import { makeTableColumnMeta } from '../../../helpers/column-meta-fixtures'
import { makeCellEditorProps } from '../../../helpers/monaco-fakes'
import { TEST_TAB_ID } from '../../../helpers/test-constants'
import { gridEditorButton, nullToggleButton } from './test-helpers'

describe('EnumCellEditor — store syncing', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  function makeEnumProps(overrides: Partial<CellEditorBaseProps> = {}): CellEditorBaseProps {
    return makeCellEditorProps({
      row: { col_0: 1, col_2: 'active' },
      column: { key: 'col_2' },
      columnMeta: makeTableColumnMeta({
        name: 'status',
        dataType: 'ENUM',
        enumValues: ['active', 'inactive', 'pending'],
      }),
      tabId: TEST_TAB_ID,
      updateCellValue: vi.fn(),
      syncCellValue: vi.fn(),
      ...overrides,
    })
  }

  it('shows the FK trigger next to the enum trigger', () => {
    const props = makeEnumProps({
      foreignKey: {
        columnName: 'col_2',
        referencedDatabase: 'app',
        referencedTable: 'status_lookup',
        referencedColumn: 'id',
        constraintName: 'fk_status',
      },
    })
    render(
      <FkLookupProvider onFkLookup={vi.fn()}>
        <EnumCellEditor {...props} />
      </FkLookupProvider>
    )

    expect(document.querySelector('[data-sqllumen-grid-editor="enum-inline"]')).toBeTruthy()
    expect(screen.getByTestId('fk-lookup-trigger')).toBeInTheDocument()
  })

  it('closes the overlay before requesting FK lookup via F4', () => {
    const onFkLookup = vi.fn()
    const props = makeEnumProps({
      foreignKey: {
        columnName: 'col_2',
        referencedDatabase: 'app',
        referencedTable: 'status_lookup',
        referencedColumn: 'id',
        constraintName: 'fk_status',
      },
    })
    render(
      <FkLookupProvider onFkLookup={onFkLookup}>
        <EnumCellEditor {...props} />
      </FkLookupProvider>
    )

    const trigger = gridEditorButton()
    fireEvent.keyDown(trigger, { key: 'F4' })

    expect(props.onClose).toHaveBeenCalledWith(true, false)
    expect(onFkLookup).toHaveBeenCalledWith(expect.objectContaining({ source: 'keyboard' }))
  })

  it('uses the dropdown as the full overlay editor when requested', () => {
    const props = makeEnumProps()
    render(<EnumCellEditor {...props} fullOverlay />)

    expect(document.querySelector('[data-sqllumen-grid-editor="enum-overlay"]')).toBeTruthy()
    expect(screen.queryByTestId('fk-lookup-trigger')).not.toBeInTheDocument()
    expect(document.querySelector('[data-null-toggle]')).toBeFalsy()
  })

  it('opens the full-overlay enum dropdown from the trigger', async () => {
    const user = userEvent.setup()
    const props = makeEnumProps()
    render(<EnumCellEditor {...props} fullOverlay />)

    const trigger = gridEditorButton()
    await user.click(trigger)

    expect(screen.getByRole('listbox', { name: 'col_2' })).toBeInTheDocument()
  })

  it('keeps the full-overlay enum editor open while focus moves into the dropdown listbox', async () => {
    const user = userEvent.setup()
    const props = makeEnumProps()
    render(<EnumCellEditor {...props} fullOverlay />)

    const trigger = gridEditorButton()
    await user.click(trigger)

    const listbox = screen.getByRole('listbox', { name: 'col_2' })
    expect(listbox).toHaveFocus()
    expect(props.onClose).not.toHaveBeenCalled()
  })

  it('calls syncCellValue when selecting a new enum value', async () => {
    const user = userEvent.setup()
    const props = makeEnumProps()
    render(<EnumCellEditor {...props} />)

    const combo = gridEditorButton()
    expect(combo).toBeTruthy()

    await user.click(combo)
    await user.click(screen.getByRole('option', { name: 'inactive' }))

    expect(props.syncCellValue).toHaveBeenCalledWith(TEST_TAB_ID, {
      rowData: expect.any(Object),
      column: 'col_2',
      value: 'inactive',
    })
  })

  it('calls onRowChange when selecting a new enum value', async () => {
    const user = userEvent.setup()
    const props = makeEnumProps()
    render(<EnumCellEditor {...props} />)

    const combo = gridEditorButton()
    await user.click(combo)
    await user.click(screen.getByRole('option', { name: 'inactive' }))

    expect(props.onRowChange).toHaveBeenCalledWith({ col_0: 1, col_2: 'inactive' })
  })

  it('calls syncCellValue when toggling NULL on', () => {
    const props = makeEnumProps()
    render(<EnumCellEditor {...props} />)

    const nullBtn = nullToggleButton()
    fireEvent.click(nullBtn)

    expect(props.syncCellValue).toHaveBeenCalledWith(TEST_TAB_ID, {
      rowData: expect.any(Object),
      column: 'col_2',
      value: null,
    })
  })

  it('calls onRowChange with null when toggling NULL on', () => {
    const props = makeEnumProps()
    render(<EnumCellEditor {...props} />)

    const nullBtn = nullToggleButton()
    fireEvent.click(nullBtn)

    expect(props.onRowChange).toHaveBeenCalledWith({ col_0: 1, col_2: null })
  })

  it('calls onClose(false, false) on Escape', () => {
    const props = makeEnumProps()
    render(<EnumCellEditor {...props} />)

    const combo = gridEditorButton()
    fireEvent.keyDown(combo, { key: 'Escape' })

    expect(props.onClose).toHaveBeenCalledWith(false, false)
  })

  it('calls onRowChange with commit=true on Tab', () => {
    const props = makeEnumProps()
    render(<EnumCellEditor {...props} />)

    const combo = gridEditorButton()
    fireEvent.keyDown(combo, { key: 'Tab' })

    expect(props.onRowChange).toHaveBeenCalledWith({ col_0: 1, col_2: 'active' }, true)
  })

  it('keeps the enum dropdown open without closing the editor on trigger click', async () => {
    const user = userEvent.setup()
    const props = makeEnumProps()
    render(<EnumCellEditor {...props} />)

    const combo = gridEditorButton()
    await user.click(combo)

    expect(screen.getByRole('listbox', { name: 'col_2' })).toBeInTheDocument()
    expect(props.onClose).not.toHaveBeenCalled()
  })

  it('commits and closes after choosing an enum option with the keyboard', async () => {
    const user = userEvent.setup()
    const props = makeEnumProps()
    render(<EnumCellEditor {...props} />)

    const combo = gridEditorButton()
    await user.click(combo)
    await user.keyboard('i')
    await user.keyboard('{Enter}')

    expect(props.onRowChange).toHaveBeenCalledWith({ col_0: 1, col_2: 'inactive' })
    expect(props.onClose).toHaveBeenCalledWith(true, true)
  })

  it('commits and closes after clicking an enum option', async () => {
    const user = userEvent.setup()
    const props = makeEnumProps()
    render(<EnumCellEditor {...props} />)

    const combo = gridEditorButton()
    await user.click(combo)
    await user.click(screen.getByRole('option', { name: 'inactive' }))

    expect(props.onRowChange).toHaveBeenCalledWith({ col_0: 1, col_2: 'inactive' })
    expect(props.onClose).toHaveBeenCalledWith(true, true)
  })

  it('does not close on trigger blur while focus moves into the portaled listbox', async () => {
    const user = userEvent.setup()
    const props = makeEnumProps()
    render(<EnumCellEditor {...props} />)

    const combo = gridEditorButton()
    await user.click(combo)

    const listbox = screen.getByRole('listbox', { name: 'col_2' })
    fireEvent.blur(combo, { relatedTarget: listbox })

    await Promise.resolve()

    expect(props.onClose).not.toHaveBeenCalledWith(true, false)
  })

  it('does not close on trigger blur while focus moves into a portaled option', async () => {
    const user = userEvent.setup()
    const props = makeEnumProps()
    render(<EnumCellEditor {...props} />)

    const combo = gridEditorButton()
    await user.click(combo)

    const option = screen.getByRole('option', { name: 'inactive' })
    fireEvent.blur(combo, { relatedTarget: option })

    await Promise.resolve()

    expect(props.onClose).not.toHaveBeenCalledWith(true, false)
  })

  it('Escape cancels the enum edit even when the dropdown is open', async () => {
    const user = userEvent.setup()
    const props = makeEnumProps()
    render(<EnumCellEditor {...props} />)

    const combo = gridEditorButton()
    await user.click(combo)
    await user.keyboard('{Escape}')

    expect(props.onClose).toHaveBeenCalledWith(false, false)
  })

  it('typeahead works with uppercase letters', async () => {
    const user = userEvent.setup()
    const props = makeEnumProps()
    render(<EnumCellEditor {...props} />)

    const combo = gridEditorButton()
    await user.click(combo)
    await user.keyboard('I')
    await user.keyboard('{Enter}')

    expect(props.onRowChange).toHaveBeenCalledWith({ col_0: 1, col_2: 'inactive' })
    expect(props.onClose).toHaveBeenCalledWith(true, true)
  })
})
