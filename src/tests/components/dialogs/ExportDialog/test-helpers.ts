import { vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useQueryStore } from '../../../../stores/query-store'
import { ipc } from '../../../ipc-mock'
import { setInputValue } from '../../../helpers/dom-test-utils'
import { pickDropdownOptionByName, withOpenDropdown } from '../../../helpers/dropdown-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import { DEFAULT_EXPORT_RESULTS_RESPONSE } from './ExportDialog.fixtures'

export const EXPORT_CSV_PATH = '/tmp/export.csv'
export const EXPORT_SQL_PATH = '/tmp/export.sql'
export const EXPORT_ALL_CSV_PATH = '/tmp/all.csv'
export const EXPORT_VIEW_CSV_PATH = '/tmp/view.csv'
export const IPC_WAIT_TIMEOUT_MS = 5000
export const EXPORT_TEST_TIMEOUT_MS = 15000
export const PROGRESS_POLL_TIMEOUT_MS = 1500

export interface ExportResultsCallPayload {
  connectionId?: string
  tabId?: string
  resultIndex?: number
  rowIndices?: number[]
  options?: Record<string, unknown>
}

export function setUpExportDialogTest(): void {
  ipc.override('export_results', () => DEFAULT_EXPORT_RESULTS_RESPONSE)
  ipc.override('plugin:dialog|save', () => '/mock/path/export.csv')
  useQueryStore.setState({ tabs: {} })
}

export const EXPORT_FORMAT_REGEX: Record<'csv' | 'json' | 'xlsx' | 'sql-insert', RegExp> = {
  csv: /CSV \(Comma Separated Values\)/,
  json: /JSON \(JavaScript Object Notation\)/,
  xlsx: /Excel \(\.xlsx\)/,
  'sql-insert': /SQL INSERT statements/,
}

export const EXPORT_FORMAT_LABELS = {
  csv: 'CSV (Comma Separated Values)',
  json: 'JSON (JavaScript Object Notation)',
  xlsx: 'Excel (.xlsx)',
  'sql-insert': 'SQL INSERT statements',
} as const

export const EXPORT_FORMAT_DESCRIPTIONS = [
  'Comma Separated Values',
  'JSON array of objects',
  'Excel Spreadsheet (.xlsx)',
  'SQL INSERT statements',
] as const

export async function pickExportFormat(
  _user: ReturnType<typeof userEvent.setup>,
  formatKey: keyof typeof EXPORT_FORMAT_REGEX
) {
  await pickDropdownOptionByName('export-format-select', EXPORT_FORMAT_REGEX[formatKey])
}

export async function withExportFormatListbox(run: (listbox: HTMLElement) => void): Promise<void> {
  await withOpenDropdown('export-format-select', () => run(screen.getByRole('listbox')))
}

export function setExportDestinationPath(path: string) {
  setInputValue('export-file-path-input', path)
}

export const defaultProps = {
  connectionId: TEST_CONNECTION_ID,
  tabId: TEST_TAB_ID,
  onClose: vi.fn(),
}
