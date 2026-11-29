import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CopyToHostDialog from '../../../../components/dialogs/CopyToHostDialog'
import {
  defaultProps,
  setUpCopyToHostDialogTest,
  waitForLoaded,
  selectFromDropdown,
} from './test-helpers'

beforeEach(() => {
  setUpCopyToHostDialogTest()
})

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('CopyToHostDialog', () => {
  it('renders five categories and disables empty categories', async () => {
    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()

    expect(screen.getByTestId('copy-category-tables')).toBeInTheDocument()
    expect(screen.getByTestId('copy-category-procedures')).toBeInTheDocument()
    expect(screen.getByTestId('copy-category-functions')).toBeInTheDocument()
    expect(screen.getByTestId('copy-category-triggers')).toBeInTheDocument()
    // Events category is empty (0) -> disabled
    expect(screen.getByTestId('copy-category-events')).toBeDisabled()
  })

  it('checks the pre-selected object and expands its category on mount', async () => {
    render(
      <CopyToHostDialog
        {...defaultProps}
        preSelectedObject={{ category: 'procedures', name: 'sp_recalc' }}
      />
    )
    await waitForLoaded()

    const checkbox = await screen.findByTestId<HTMLInputElement>('copy-object-procedures-sp_recalc')
    expect(checkbox.checked).toBe(true)
  })

  it('toggles all objects in a category via select-all and shows indeterminate for partial', async () => {
    const user = userEvent.setup()
    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()

    const categoryCheckbox = screen.getByTestId<HTMLInputElement>('copy-category-tables')

    // Select all
    await user.click(categoryCheckbox)
    expect(screen.getByTestId<HTMLInputElement>('copy-object-tables-users').checked).toBe(true)
    expect(screen.getByTestId<HTMLInputElement>('copy-object-tables-orders').checked).toBe(true)
    expect(categoryCheckbox.checked).toBe(true)

    // Deselect one -> indeterminate
    await user.click(screen.getByTestId('copy-object-tables-users'))
    expect(categoryCheckbox.indeterminate).toBe(true)
    expect(categoryCheckbox.checked).toBe(false)
  })

  it('disables the data block for "Structure only" and the structure block for "Data only"', async () => {
    const user = userEvent.setup()
    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()

    // Structure only -> data block disabled with note
    await selectFromDropdown(user, 'copy-type', 'structureOnly')
    expect(screen.getByTestId('copy-data-group')).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByTestId('copy-data-na')).toBeInTheDocument()
    expect(screen.getByTestId('copy-truncate')).toBeDisabled()

    // Data only -> structure block disabled with note
    await selectFromDropdown(user, 'copy-type', 'dataOnly')
    expect(screen.getByTestId('copy-structure-group')).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByTestId('copy-structure-na')).toBeInTheDocument()
    expect(screen.getByTestId('copy-drop-if-exists')).toBeDisabled()
    expect(screen.getByText('CREATE TABLE IF NOT EXISTS')).toBeInTheDocument()
  })

  it('keeps non-table selections enabled in "Data only" mode', async () => {
    const user = userEvent.setup()
    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()

    await user.click(screen.getByTestId('copy-object-procedures-sp_recalc'))
    expect(screen.getByTestId('copy-object-procedures-sp_recalc')).toBeChecked()
    expect(screen.getByTestId('copy-objects-section')).toHaveTextContent('Objects (1)')

    await selectFromDropdown(user, 'copy-type', 'dataOnly')

    expect(screen.getByTestId('copy-object-procedures-sp_recalc')).toBeChecked()
    expect(screen.getByTestId('copy-object-procedures-sp_recalc')).toBeEnabled()
    expect(screen.getByTestId('copy-category-procedures')).toBeEnabled()
    expect(screen.getByTestId('copy-objects-section')).toHaveTextContent('Objects (1)')
  })
})
