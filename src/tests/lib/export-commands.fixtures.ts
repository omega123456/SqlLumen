export const CSV_EXPORT_RESPONSE = { bytesWritten: 2048, rowsExported: 10 }

export const SQL_INSERT_EXPORT_RESPONSE = { bytesWritten: 512, rowsExported: 5 }

export const SINGLE_ROW_EXPORT_RESPONSE = { bytesWritten: 100, rowsExported: 1 }

export const COMPLETED_STREAM_EXPORT_PROGRESS = {
  status: 'completed',
  rowsWritten: 10,
  bytesWritten: 100,
  elapsedMs: 5,
  stoppedAtSheetLimit: true,
  error: null,
}
