import { vi } from 'vitest'
import type { TableDataColumnMeta } from '../../../../types/schema'
import type { CellEditorParams } from '../../../../components/shared/useCellEditor'
import type { EditorCallbacksContextType } from '../../../../components/shared/editor-callbacks-context'
import { makeTableColumnMeta } from '../../../helpers/column-meta-fixtures'
import { makeCellEditorProps } from '../../../helpers/monaco-fakes'
import { TEST_TAB_ID } from '../../../helpers/test-constants'

export type DateTimeCellEditorProps = CellEditorParams & EditorCallbacksContextType

export function makeColumnMeta(
  name: string,
  dataType: string,
  overrides: Partial<TableDataColumnMeta> = {}
): TableDataColumnMeta {
  return makeTableColumnMeta({ name: name, dataType: dataType, isNullable: false, ...overrides })
}

export function makeMockProps(
  overrides: Partial<DateTimeCellEditorProps> = {}
): DateTimeCellEditorProps {
  return {
    ...makeCellEditorProps({
      row: { id: 1, created_at: '2023-11-24' },
      column: { key: 'created_at' },
      columnMeta: makeColumnMeta('created_at', 'DATETIME', { isNullable: true }),
    }),
    tabId: TEST_TAB_ID,
    updateCellValue: recordEditedCellValue,
    syncCellValue: ignoreCellSync,
    ...overrides,
  }
}

export const editedCellValues: Record<string, unknown> = {}

export function recordEditedCellValue(_tabId: string, column: string, value: unknown) {
  editedCellValues[column] = value
}

export function ignoreCellSync() {}

export function setUpDateTimeCellEditorTest(): void {
  vi.clearAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2025-06-15T10:00:00Z'))
  for (const column of Object.keys(editedCellValues)) delete editedCellValues[column]
}

export function cleanUpDateTimeCellEditorTest(): void {
  vi.useRealTimers()
}
