import { render, screen, waitFor } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { expect } from 'vitest'
import { ColumnEditor } from '../../../../components/table-designer/ColumnEditor'
import { useTableDesignerStore } from '../../../../stores/table-designer-store'
import type { TableDesignerTabState } from '../../../../stores/table-designer-store'
import { TEST_TAB_ID } from '../../../helpers/test-constants'
import { makeDesignerTabState, seedDesignerTab } from '../../../helpers/table-designer-test-utils'

export function columnNames(getTab: () => TableDesignerTabState | undefined) {
  return getTab()?.currentSchema.columns.map((column) => column.name)
}

export function makeDefaultSchema(): NonNullable<TableDesignerTabState['originalSchema']> {
  return {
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
  }
}

export function makeTabState(
  overrides: Partial<TableDesignerTabState> = {}
): TableDesignerTabState {
  return makeDesignerTabState({
    originalSchema: makeDefaultSchema(),
    currentSchema: makeDefaultSchema(),
    selectedSubTab: 'columns',
    ...overrides,
  })
}

export function seedStore(overrides: Partial<TableDesignerTabState> = {}) {
  seedDesignerTab(makeTabState(overrides))
}

export function setUpColumnEditorTest(): void {
  useTableDesignerStore.getState().cleanupTab(TEST_TAB_ID)
  useTableDesignerStore.setState({ tabs: {} })
}

export function renderEditor(overrides: Partial<TableDesignerTabState> = {}) {
  const user = userEvent.setup()
  seedStore(overrides)
  render(<ColumnEditor tabId={TEST_TAB_ID} />)
  return {
    user: user,
    getTab: () => useTableDesignerStore.getState().tabs[TEST_TAB_ID],
  }
}

export const openDefaultModePicker = async (user: UserEvent, row: number) => {
  await user.click(screen.getByTestId(`column-default-mode-${row}`))
  await waitFor(() =>
    expect(screen.getByRole('option', { name: 'No default' })).toBeInTheDocument()
  )
}

export const selectDefaultMode = async (user: UserEvent, row: number, modeName: string) => {
  await openDefaultModePicker(user, row)
  await user.click(screen.getByRole('option', { name: modeName }))
}
