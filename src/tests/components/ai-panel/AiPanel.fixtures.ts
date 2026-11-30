export const DIFF_TRIGGER_RANGE = {
  startLineNumber: 1,
  endLineNumber: 3,
  startColumn: 1,
  endColumn: 10,
}

export const RUNNING_REEMBED_STATUS = { status: 'running' as const, done: 3, total: 10 }

export const FINISHING_REEMBED_STATUS = { status: 'running' as const, done: 5, total: 5 }
