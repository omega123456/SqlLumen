import { vi } from 'vitest'
import { render } from '@testing-library/react'
import type { GridColumnDescriptor } from '../../../../types/shared-data-view'
import { BaseFormView } from '../../../../components/shared/BaseFormView'
import type { BaseFormViewProps } from '../../../../types/shared-data-view'
import { stubClipboard } from '../../../helpers/dom-test-utils'
import { TEST_DATABASE } from '../../../helpers/test-constants'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export const mockColumns: GridColumnDescriptor[] = [
  {
    key: 'id',
    displayName: 'id',
    dataType: 'INT',
    editable: false,
    isBinary: false,
    isNullable: false,
    isPrimaryKey: true,
    isUniqueKey: false,
  },
  {
    key: 'name',
    displayName: 'name',
    dataType: 'VARCHAR',
    editable: true,
    isBinary: false,
    isNullable: true,
    isPrimaryKey: false,
    isUniqueKey: false,
  },
  {
    key: 'avatar',
    displayName: 'avatar',
    dataType: 'BLOB',
    editable: true,
    isBinary: true,
    isNullable: true,
    isPrimaryKey: false,
    isUniqueKey: false,
  },
]

export const mockRow: unknown[] = [1, 'Alice', '[BLOB - 128 bytes]']

export function defaultProps(overrides: Partial<BaseFormViewProps> = {}): BaseFormViewProps {
  return {
    columns: mockColumns,
    currentRow: mockRow,
    totalRows: 1,
    currentAbsoluteIndex: 0,
    isFirstRecord: true,
    isLastRecord: true,
    editState: null,
    testId: 'base-form-view',
    ...overrides,
  }
}

export function renderForm(overrides: Partial<BaseFormViewProps> = {}) {
  return render(<BaseFormView {...defaultProps(overrides)} />)
}

// Temporal + enum columns for specialised tests
export const temporalColumns: GridColumnDescriptor[] = [
  {
    key: 'id',
    displayName: 'id',
    dataType: 'INT',
    editable: false,
    isBinary: false,
    isNullable: false,
    isPrimaryKey: true,
    isUniqueKey: false,
  },
  {
    key: 'created_at',
    displayName: 'created_at',
    dataType: 'DATETIME',
    editable: true,
    isBinary: false,
    isNullable: true,
    isPrimaryKey: false,
    isUniqueKey: false,
  },
  {
    key: 'login_time',
    displayName: 'login_time',
    dataType: 'TIME',
    editable: true,
    isBinary: false,
    isNullable: true,
    isPrimaryKey: false,
    isUniqueKey: false,
  },
]

export const enumColumns: GridColumnDescriptor[] = [
  {
    key: 'id',
    displayName: 'id',
    dataType: 'INT',
    editable: false,
    isBinary: false,
    isNullable: false,
    isPrimaryKey: true,
    isUniqueKey: false,
  },
  {
    key: 'status',
    displayName: 'status',
    dataType: 'ENUM',
    editable: true,
    isBinary: false,
    isNullable: true,
    isPrimaryKey: false,
    isUniqueKey: false,
    enumValues: ['active', 'disabled'],
  },
]

export const jsonColumns: GridColumnDescriptor[] = [
  {
    key: 'id',
    displayName: 'id',
    dataType: 'INT',
    editable: false,
    isBinary: false,
    isNullable: false,
    isPrimaryKey: true,
    isUniqueKey: false,
  },
  {
    key: 'payload',
    displayName: 'payload',
    dataType: 'JSON',
    editable: true,
    isBinary: false,
    isNullable: true,
    isPrimaryKey: false,
    isUniqueKey: false,
  },
]

export const fkColumns: GridColumnDescriptor[] = [
  {
    key: 'user_id',
    displayName: 'user_id',
    dataType: 'INT',
    editable: true,
    isBinary: false,
    isNullable: false,
    isPrimaryKey: false,
    isUniqueKey: false,
    foreignKey: {
      columnName: 'user_id',
      referencedDatabase: TEST_DATABASE,
      referencedTable: 'users',
      referencedColumn: 'id',
      constraintName: 'fk_orders_user',
    },
  },
]

export function setUpBaseFormViewTest(): void {
  vi.clearAllMocks()
  stubClipboard()
}
