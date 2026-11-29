import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { IndexEditor } from '../../../components/table-designer/IndexEditor'
import { useTableDesignerStore } from '../../../stores/table-designer-store'
import type { TableDesignerTabState } from '../../../stores/table-designer-store'
import { TEST_TAB_ID } from '../../helpers/test-constants'
import { makeDesignerTabState, seedDesignerTab } from '../../helpers/table-designer-test-utils'
import { INDEX_EDITOR_CURRENT_SCHEMA, INDEX_EDITOR_ORIGINAL_SCHEMA } from './IndexEditor.fixtures'

function makeTabState(overrides: Partial<TableDesignerTabState> = {}): TableDesignerTabState {
  return makeDesignerTabState({
    originalSchema: structuredClone(INDEX_EDITOR_ORIGINAL_SCHEMA),
    currentSchema: structuredClone(INDEX_EDITOR_CURRENT_SCHEMA),
    selectedSubTab: 'indexes',
    ...overrides,
  })
}

function seedStore(overrides: Partial<TableDesignerTabState> = {}) {
  seedDesignerTab(makeTabState(overrides))
}

describe('IndexEditor', () => {
  beforeEach(() => {
    useTableDesignerStore.getState().cleanupTab(TEST_TAB_ID)
    useTableDesignerStore.setState({ tabs: {} })
  })

  it('renders PRIMARY index row as non-editable', () => {
    seedStore()
    render(<IndexEditor tabId={TEST_TAB_ID} />)

    expect(screen.getByTestId('index-primary-name')).toHaveTextContent('PRIMARY')
    expect(screen.getByTestId('index-primary-type')).toHaveTextContent('PRIMARY')
    expect(screen.queryByDisplayValue('PRIMARY')).not.toBeInTheDocument()
  })

  it('PRIMARY row has no delete button', () => {
    seedStore()
    render(<IndexEditor tabId={TEST_TAB_ID} />)

    expect(screen.queryByLabelText(/Delete index PRIMARY/i)).not.toBeInTheDocument()
  })

  it('PRIMARY row columns are derived from PK columns in schema', () => {
    seedStore({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: makeTabState().currentSchema.columns.map((column) => ({
          ...column,
          isPrimaryKey: column.name === 'id' || column.name === 'email',
        })),
      },
    })
    render(<IndexEditor tabId={TEST_TAB_ID} />)

    expect(screen.getByTestId('index-primary-columns')).toHaveTextContent('id, email')
  })

  it('renders non-PRIMARY indexes from store', () => {
    seedStore()
    render(<IndexEditor tabId={TEST_TAB_ID} />)

    expect(screen.getByDisplayValue('idx_email')).toBeInTheDocument()
    expect(screen.getByDisplayValue('idx_role_id')).toBeInTheDocument()
  })

  it('Add Index button calls store.addIndex', async () => {
    const user = userEvent.setup()
    seedStore()
    render(<IndexEditor tabId={TEST_TAB_ID} />)

    await user.click(screen.getByTestId('index-editor-add'))

    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID]?.currentSchema.indexes).toEqual([
      { name: 'PRIMARY', indexType: 'PRIMARY', columns: ['id'] },
      { name: 'idx_email', indexType: 'UNIQUE', columns: ['email'] },
      { name: 'idx_role_id', indexType: 'INDEX', columns: ['role_id'] },
      { name: '', indexType: 'INDEX', columns: [] },
    ])
  })

  it('Delete button calls store.deleteIndex for non-PRIMARY row', async () => {
    const user = userEvent.setup()
    seedStore()
    render(<IndexEditor tabId={TEST_TAB_ID} />)

    await user.click(screen.getByTestId('index-delete-0'))

    expect(
      useTableDesignerStore
        .getState()
        .tabs[TEST_TAB_ID]?.currentSchema.indexes.map((index) => index.name)
    ).toEqual(['PRIMARY', 'idx_role_id'])
  })

  it('Delete button absent/disabled for PRIMARY row', async () => {
    const user = userEvent.setup()
    seedStore()
    render(<IndexEditor tabId={TEST_TAB_ID} />)

    await user.click(screen.getByTestId('index-row-primary'))

    expect(screen.getByTestId('index-editor-delete-selected')).toBeDisabled()
  })

  it('Delete Selected button deletes the selected non-PRIMARY row', async () => {
    const user = userEvent.setup()
    seedStore()
    render(<IndexEditor tabId={TEST_TAB_ID} />)

    await user.click(screen.getByTestId('index-row-1'))
    await user.click(screen.getByTestId('index-editor-delete-selected'))

    expect(
      useTableDesignerStore
        .getState()
        .tabs[TEST_TAB_ID]?.currentSchema.indexes.map((index) => index.name)
    ).toEqual(['PRIMARY', 'idx_email'])
  })

  it('Columns popover shows all current column names as checkboxes', async () => {
    const user = userEvent.setup()
    seedStore()
    render(<IndexEditor tabId={TEST_TAB_ID} />)

    await user.click(screen.getByTestId('index-columns-button-0'))

    expect(screen.getByTestId('index-columns-button-0-option-id')).toBeInTheDocument()
    expect(screen.getByTestId('index-columns-button-0-option-email')).toBeInTheDocument()
    expect(screen.getByTestId('index-columns-button-0-option-role_id')).toBeInTheDocument()
  })

  it('Columns selector uses a multi-select listbox rendered in document.body', async () => {
    const user = userEvent.setup()
    seedStore()
    render(<IndexEditor tabId={TEST_TAB_ID} />)

    await user.click(screen.getByTestId('index-columns-button-0'))

    const listbox = screen.getByRole('listbox', { name: 'Index columns' })
    expect(listbox).toHaveAttribute('aria-multiselectable', 'true')
    expect(listbox.parentElement).toBe(document.body)
    expect(screen.getByRole('option', { name: 'id' })).toBeInTheDocument()
  })

  it('Columns popover multi-select updates index columns in store', async () => {
    const user = userEvent.setup()
    seedStore()
    render(<IndexEditor tabId={TEST_TAB_ID} />)

    await user.click(screen.getByTestId('index-columns-button-0'))
    await user.click(screen.getByTestId('index-columns-button-0-option-id'))

    expect(
      useTableDesignerStore.getState().tabs[TEST_TAB_ID]?.currentSchema.indexes[1]?.columns
    ).toEqual(['id', 'email'])
  })

  it('Columns selector trigger summarises the selection when many columns are selected', () => {
    seedStore({
      currentSchema: {
        ...makeTabState().currentSchema,
        indexes: [
          { name: 'PRIMARY', indexType: 'PRIMARY', columns: ['id'] },
          {
            name: 'idx_many',
            indexType: 'INDEX',
            columns: ['id', 'email', 'role_id'],
          },
        ],
      },
    })
    render(<IndexEditor tabId={TEST_TAB_ID} />)

    const trigger = screen.getByTestId('index-columns-button-0')
    expect(trigger).toHaveTextContent('3 selected')
  })

  it('Columns selector closes on outside click', async () => {
    const user = userEvent.setup()
    seedStore()
    render(<IndexEditor tabId={TEST_TAB_ID} />)

    await user.click(screen.getByTestId('index-columns-button-0'))
    expect(screen.getByRole('listbox', { name: 'Index columns' })).toBeInTheDocument()

    await user.click(document.body)

    expect(screen.queryByRole('listbox', { name: 'Index columns' })).not.toBeInTheDocument()
  })

  it('Columns selector shows empty state when there are no designer columns', () => {
    seedStore({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [],
      },
    })
    render(<IndexEditor tabId={TEST_TAB_ID} />)

    expect(screen.getByTestId('index-columns-button-0')).toHaveTextContent('Add columns first')
  })

  it('Type dropdown update calls store.updateIndex', async () => {
    const user = userEvent.setup()
    seedStore()
    render(<IndexEditor tabId={TEST_TAB_ID} />)

    await user.click(screen.getByTestId('index-type-1'))
    await user.click(screen.getByRole('option', { name: 'FULLTEXT' }))

    expect(
      useTableDesignerStore.getState().tabs[TEST_TAB_ID]?.currentSchema.indexes[2]?.indexType
    ).toBe('FULLTEXT')
  })

  it('shows validation error on duplicate index name', () => {
    seedStore({
      validationErrors: {
        'indexes.1.name': 'Duplicate index name',
      },
    })
    render(<IndexEditor tabId={TEST_TAB_ID} />)

    expect(screen.getByTestId('index-name-0')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByTestId('index-name-error-0')).toHaveTextContent('Duplicate index name')
  })

  it('shows validation error when columns is empty', () => {
    seedStore({
      validationErrors: {
        'indexes.2.columns': 'At least one column required',
      },
    })
    render(<IndexEditor tabId={TEST_TAB_ID} />)

    expect(screen.getByTestId('index-columns-button-1')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByTestId('index-columns-error-1')).toHaveTextContent(
      'At least one column required'
    )
  })
})
