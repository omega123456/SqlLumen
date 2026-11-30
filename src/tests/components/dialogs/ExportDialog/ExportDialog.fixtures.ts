export interface ExportProgressFixture {
  status: 'running' | 'completed' | 'cancelled' | 'failed'
  rowsWritten: number
  bytesWritten: number
  elapsedMs: number
  stoppedAtSheetLimit: boolean
  error: string | null
}

const BYTES_PER_MIB = 1024 * 1024

function makeRunningProgress(
  rowsWritten: number,
  bytesWritten = 0,
  elapsedMs = 0
): ExportProgressFixture {
  return {
    status: 'running',
    rowsWritten: rowsWritten,
    bytesWritten: bytesWritten,
    elapsedMs: elapsedMs,
    stoppedAtSheetLimit: false,
    error: null,
  }
}

export const DEFAULT_EXPORT_RESULTS_RESPONSE = { bytesWritten: 1024, rowsExported: 5 }

export const TRUNCATED_RESULT_METRICS = {
  totalRows: 100_000,
  viewRowCount: 2_340,
  rowCeiling: 100_000,
}

export const EXPORT_PROGRESS_FIXTURES = {
  idle: makeRunningProgress(0),
  restarted: makeRunningProgress(1),
  streamingCsv: makeRunningProgress(1_240_000, 318 * BYTES_PER_MIB, 42_000),
  cancelledCsv: { ...makeRunningProgress(1_240_100), status: 'cancelled' as const },
  streamingXlsx: makeRunningProgress(1_500, 0, 65_000),
  smallRunning: makeRunningProgress(10, 2048, 1_000),
  completedLarge: { ...makeRunningProgress(250_000), status: 'completed' as const },
  failedDeadlock: {
    ...makeRunningProgress(3),
    status: 'failed' as const,
    error: 'Query failed: Deadlock found',
  },
  tabSwitchRunning: makeRunningProgress(5, 10, 0),
}
