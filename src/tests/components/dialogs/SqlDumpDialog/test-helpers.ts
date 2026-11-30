import { vi } from 'vitest'
import { screen } from '@testing-library/react'
import { ipc } from '../../../ipc-mock'
import { setInputValue } from '../../../helpers/dom-test-utils'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import { MOCK_DATABASES, MOCK_PROGRESS_COMPLETED } from './SqlDumpDialog.fixtures'

export { MOCK_DATABASES, MOCK_PROGRESS_COMPLETED }

export function setFilePath(path: string) {
  setInputValue('dump-file-path-input', path)
}

export async function waitForDumpDialogLoaded() {
  await screen.findByTestId('dump-object-tree')
}

export function setUpSqlDumpDialogTest(): void {
  ipc.override('list_exportable_objects', () => MOCK_DATABASES)
  ipc.override('start_sql_dump', () => 'job-1')
  ipc.override('get_dump_progress', () => MOCK_PROGRESS_COMPLETED)
  ipc.override('plugin:dialog|save', () => '/mock/path/dump.sql')
}

export const defaultProps = {
  connectionId: TEST_CONNECTION_ID,
  onClose: vi.fn(),
}
