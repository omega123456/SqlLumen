import { ipc } from '../../ipc-mock'
import { DEFAULT_FETCH_RESPONSE, SECOND_ROW_ID } from './table-data-commands.fixtures'

export { DEFAULT_FETCH_RESPONSE, SECOND_ROW_ID }
export const INSERTED_ROW_ID = 3
export const CSV_EXPORT_PATH = '/tmp/export.csv'

export const DEFAULT_INSERT_RESPONSE = [
  ['id', INSERTED_ROW_ID],
  ['name', 'Charlie'],
]

export function setUpTableDataCommandsTest(): void {
  ipc.override('fetch_table_data', () => DEFAULT_FETCH_RESPONSE)
  ipc.override('update_table_row', () => null)
  ipc.override('insert_table_row', () => DEFAULT_INSERT_RESPONSE)
  ipc.override('delete_table_row', () => null)
  ipc.override('export_table_data', () => null)
}

export function payloadOf(call: unknown): Record<string, unknown> {
  return (call as { payload: Record<string, unknown> }).payload
}
