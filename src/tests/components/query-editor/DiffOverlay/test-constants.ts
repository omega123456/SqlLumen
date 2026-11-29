import { vi } from 'vitest'

export const DEFAULT_END_COLUMN = 20
export const MODELS_PER_PAIR = 2
export const MULTILINE_MODEL_LINE_COUNT = 5
export const MODIFIED_HUNK_LINE = 3
export const MODIFIED_LINE_MAX_COLUMN = 10

export const DEFAULT_RANGE = {
  startLineNumber: 1,
  endLineNumber: 1,
  startColumn: 1,
  endColumn: DEFAULT_END_COLUMN,
}

export const DEFAULT_PROPS = {
  originalSql: 'SELECT * FROM users',
  proposedSql: 'SELECT id, name FROM users WHERE active = 1',
  originalRange: DEFAULT_RANGE,
  onAccept: vi.fn(),
  onReject: vi.fn(),
}
