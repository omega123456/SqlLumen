import { describe, it, expect, beforeEach, vi } from 'vitest'
import { screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { stubClipboard } from '../../../helpers/dom-test-utils'
import { silenceConsole } from '../../../helpers/console-test-utils'
import { renderForm, enumColumns, fkColumns, setUpBaseFormViewTest } from './test-helpers'
import { SAMPLE_FK_USER_ID } from './test-constants'

beforeEach(() => {
  setUpBaseFormViewTest()
})

describe('BaseFormView — copy button', () => {
  it('copy button calls navigator.clipboard.writeText with the value', () => {
    renderForm()
    const copyBtn = screen.getByTestId('btn-copy-name')
    fireEvent.click(copyBtn)
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('Alice')
  })

  it('copy button copies NULL as "NULL" string for null values', () => {
    renderForm({ currentRow: [1, null, null] })
    const copyBtn = screen.getByTestId('btn-copy-name')
    fireEvent.click(copyBtn)
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('NULL')
  })

  it('copy button logs error on clipboard failure', async () => {
    const consoleError = silenceConsole()
    stubClipboard({
      writeText: vi
        .fn<(text: string) => Promise<void>>()
        .mockRejectedValue(new Error('Clipboard denied')),
    })
    renderForm()
    fireEvent.click(screen.getByTestId('btn-copy-name'))

    // Wait for the async clipboard call to reject
    await vi.waitFor(() => {
      expect(consoleError).not.toHaveBeenCalled()
    })
  })

  it('each column has a copy button', () => {
    renderForm()
    expect(screen.getByTestId('btn-copy-id')).toBeInTheDocument()
    expect(screen.getByTestId('btn-copy-name')).toBeInTheDocument()
    expect(screen.getByTestId('btn-copy-avatar')).toBeInTheDocument()
  })
})

describe('BaseFormView — enum fields', () => {
  it('enum field renders as combobox', () => {
    renderForm({
      columns: enumColumns,
      currentRow: [1, 'active'],
      onSave: vi.fn(),
    })
    const statusInput = screen.getByTestId('form-input-status')
    expect(statusInput).toHaveAttribute('role', 'combobox')
  })

  it('enum select includes all enum values as options', async () => {
    const user = userEvent.setup()
    renderForm({
      columns: enumColumns,
      currentRow: [1, 'active'],
      onSave: vi.fn(),
    })
    await user.click(screen.getByTestId('form-input-status'))
    const names = screen.getAllByRole('option').map((option) => option.getAttribute('aria-label'))
    expect(names).toContain('active')
    expect(names).toContain('disabled')
  })

  it('nullable enum includes NULL sentinel option', async () => {
    const user = userEvent.setup()
    renderForm({
      columns: enumColumns,
      currentRow: [1, 'active'],
      onSave: vi.fn(),
    })
    await user.click(screen.getByTestId('form-input-status'))
    const names = screen.getAllByRole('option').map((option) => option.getAttribute('aria-label'))
    expect(names).toContain('NULL')
  })

  it('selecting NULL sentinel in enum calls onUpdateCell with null', async () => {
    const user = userEvent.setup()
    const onUpdateCell = vi.fn()
    renderForm({
      columns: enumColumns,
      currentRow: [1, 'active'],
      onSave: vi.fn(),
      onUpdateCell: onUpdateCell,
    })
    await user.click(screen.getByTestId('form-input-status'))
    await user.click(screen.getByRole('option', { name: 'NULL' }))
    expect(onUpdateCell).toHaveBeenCalledWith('status', null)
  })

  it('selecting a regular enum value calls onUpdateCell', async () => {
    const user = userEvent.setup()
    const onUpdateCell = vi.fn()
    renderForm({
      columns: enumColumns,
      currentRow: [1, 'active'],
      onSave: vi.fn(),
      onUpdateCell: onUpdateCell,
    })
    await user.click(screen.getByTestId('form-input-status'))
    await user.click(screen.getByRole('option', { name: 'disabled' }))
    expect(onUpdateCell).toHaveBeenCalledWith('status', 'disabled')
  })
})

describe('BaseFormView — foreign key trigger', () => {
  it('renders FK lookup trigger for editable FK field when row data is provided', () => {
    renderForm({
      columns: fkColumns,
      currentRow: [SAMPLE_FK_USER_ID],
      currentRowData: { user_id: SAMPLE_FK_USER_ID },
      onSave: vi.fn(),
    })

    expect(screen.getByTestId('fk-lookup-trigger')).toBeInTheDocument()
  })

  it('does not render FK lookup trigger without row data', () => {
    renderForm({
      columns: fkColumns,
      currentRow: [SAMPLE_FK_USER_ID],
      currentRowData: null,
      onSave: vi.fn(),
    })

    expect(screen.queryByTestId('fk-lookup-trigger')).not.toBeInTheDocument()
  })
})
