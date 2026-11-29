/**
 * Tests for diff-overlay-utils — pure-logic helpers for the diff overlay.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  buildDiffState,
  applyDiff,
  restoreTabAfterDiff,
  DIFF_OVERLAY_INITIAL,
} from '../../../components/query-editor/diff-overlay-utils'
import type { DiffOverlayState } from '../../../components/query-editor/diff-overlay-utils'
import { useAiStore } from '../../../stores/ai-store'
import { useQueryStore } from '../../../stores/query-store'
import { useToastStore } from '../../../stores/toast-store'
import { _resetToastTimeoutsForTests } from '../../../stores/toast-store'
import { requireDefined } from '../../helpers/assertion-utils'
import type * as MonacoType from 'monaco-editor'

beforeEach(() => {
  silenceConsole()
  useToastStore.setState({ toasts: [] })
})

afterEach(() => {
  _resetToastTimeoutsForTests()
})

function makeMockEditor(
  getValueInRange: (range: unknown) => string = () => 'SELECT * FROM users'
): MonacoType.editor.IStandaloneCodeEditor & {
  _mockModel: { pushEditOperations: ReturnType<typeof vi.fn> }
} {
  const mockModel = {
    getValueInRange: vi.fn(getValueInRange),
    pushEditOperations: vi.fn(),
  }
  return {
    getModel: vi.fn(() => mockModel),
    executeEdits: vi.fn(),
    _mockModel: mockModel,
  } as unknown as MonacoType.editor.IStandaloneCodeEditor & {
    _mockModel: { pushEditOperations: ReturnType<typeof vi.fn> }
  }
}

const DEFAULT_END_COLUMN = 20
const MULTILINE_END_LINE = 3

const DEFAULT_RANGE = {
  startLineNumber: 1,
  endLineNumber: 1,
  startColumn: 1,
  endColumn: DEFAULT_END_COLUMN,
}

describe('DIFF_OVERLAY_INITIAL', () => {
  it('has visible=false, empty strings, and default range', () => {
    expect(DIFF_OVERLAY_INITIAL).toEqual({
      visible: false,
      originalSql: '',
      proposedSql: '',
      originalRange: { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 1 },
    })
  })
})

describe('buildDiffState', () => {
  it('returns null when editor model is null', () => {
    const editor = {
      getModel: vi.fn(() => null),
    } as unknown as MonacoType.editor.IStandaloneCodeEditor
    const result = buildDiffState(editor, 'SELECT 1', DEFAULT_RANGE)
    expect(result).toBeNull()
  })

  it('drops the trailing newline and delimiter when the range excludes the delimiter', () => {
    const editor = makeMockEditor(() => 'SELECT * FROM users')
    const result = requireDefined(
      buildDiffState(editor, 'SELECT id FROM users;\n', DEFAULT_RANGE),
      'diff state'
    )
    expect(result.proposedSql).toBe('SELECT id FROM users')
  })

  it('keeps the delimiter when the original range includes one', () => {
    const editor = makeMockEditor(() => 'SELECT * FROM users;')
    const result = requireDefined(
      buildDiffState(editor, 'SELECT id FROM users;\n', DEFAULT_RANGE),
      'diff state'
    )
    expect(result.proposedSql).toBe('SELECT id FROM users;')
  })
})

describe('applyDiff', () => {
  it('returns false and shows error toast when editor is null', () => {
    const state: DiffOverlayState = {
      visible: true,
      originalSql: 'SELECT * FROM users',
      proposedSql: 'SELECT id FROM users',
      originalRange: DEFAULT_RANGE,
    }

    const result = applyDiff({ editor: null, state: state, finalSql: 'SELECT id FROM users' })
    expect(result).toBe(false)

    const toasts = useToastStore.getState().toasts
    expect(toasts).toEqual([
      expect.objectContaining({
        variant: 'error',
        title: 'Could not apply changes',
      }),
    ])
  })

  it('returns false and shows error toast when editor model is null', () => {
    const editor = {
      getModel: vi.fn(() => null),
    } as unknown as MonacoType.editor.IStandaloneCodeEditor

    const state: DiffOverlayState = {
      visible: true,
      originalSql: 'SELECT * FROM users',
      proposedSql: 'SELECT id FROM users',
      originalRange: DEFAULT_RANGE,
    }

    const result = applyDiff({ editor: editor, state: state, finalSql: 'SELECT id FROM users' })
    expect(result).toBe(false)
  })
})

describe('restoreTabAfterDiff', () => {
  it('returns true and calls model.pushEditOperations with the provided finalSql', () => {
    const editor = makeMockEditor(() => 'SELECT * FROM users')
    const state: DiffOverlayState = {
      visible: true,
      originalSql: 'SELECT * FROM users',
      proposedSql: 'SELECT id FROM users',
      originalRange: DEFAULT_RANGE,
    }

    const result = applyDiff({
      editor: editor,
      state: state,
      finalSql: 'SELECT id, name FROM users WHERE active = 1',
    })
    expect(result).toBe(true)
    // Uses model.pushEditOperations to bypass readOnly (editor is locked during ai-reviewing)
    expect(editor._mockModel.pushEditOperations).toHaveBeenCalledWith(
      [],
      [expect.objectContaining({ text: 'SELECT id, name FROM users WHERE active = 1' })],
      expect.any(Function)
    )
  })

  it('calls useAiStore restoreTabStatus', () => {
    // Set up query store tab in ai-reviewing state
    useQueryStore.getState().setTabStatus('test-tab', 'ai-reviewing')

    const spy = vi.spyOn(useAiStore.getState(), 'restoreTabStatus')
    restoreTabAfterDiff('test-tab')
    expect(spy).toHaveBeenCalledWith('test-tab')
    spy.mockRestore()
  })
})

describe('handleDiffAccept flow — attachedContext staleness', () => {
  it('updates attachedContext.sql to finalSql after applyDiff + restoreTabAfterDiff', () => {
    // Simulate the full handleDiffAccept flow:
    // 1. User clicks "Ask AI" which sets attachedContext with the original SQL
    const originalSql = 'SELECT * FROM users'
    const range = { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 20 }

    useAiStore.getState().setAttachedContext(TEST_TAB_ID, { sql: originalSql, range: range })
    expect(useAiStore.getState().tabs[TEST_TAB_ID]?.attachedContext?.sql).toBe(originalSql)

    // 2. AI proposes a change, user accepts — handleDiffAccept calls applyDiff + restoreTabAfterDiff
    const finalSql = 'SELECT id, name FROM users WHERE active = 1'
    const editor = makeMockEditor(() => originalSql)
    const state: DiffOverlayState = {
      visible: true,
      originalSql: originalSql,
      proposedSql: 'SELECT id, name FROM users WHERE active = 1',
      originalRange: range,
    }

    // Set up query store tab so restoreTabAfterDiff works
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'ai-reviewing')

    const applied = applyDiff({
      editor: editor,
      state: state,
      finalSql: finalSql,
      tabId: TEST_TAB_ID,
    })
    expect(applied).toBe(true)

    restoreTabAfterDiff(TEST_TAB_ID)

    expect(useAiStore.getState().tabs[TEST_TAB_ID]?.attachedContext?.sql).toBe(finalSql)
  })
})

// ---------------------------------------------------------------------------
// computeUpdatedRange — additional coverage
// ---------------------------------------------------------------------------

import { computeUpdatedRange } from '../../../components/query-editor/diff-overlay-utils'
import { silenceConsole } from '../../helpers/console-test-utils'
import { TEST_TAB_ID } from '../../helpers/test-constants'

describe('computeUpdatedRange', () => {
  it('handles single-line replacement: end col = startColumn + sql.length', () => {
    const range = { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 20 }
    const result = computeUpdatedRange(range, 'SELECT 1')
    expect(result.startLineNumber).toBe(1)
    expect(result.startColumn).toBe(1)
    expect(result.endLineNumber).toBe(1)
    expect(result.endColumn).toBe(1 + 'SELECT 1'.length)
  })
})

describe('applyDiff — attachedContext sync edge cases', () => {
  it('does NOT update attachedContext when tab has no context set', () => {
    const range = { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 20 }
    // tab-empty has no attachedContext
    const editor = makeMockEditor()
    const state: DiffOverlayState = {
      visible: true,
      originalSql: 'SELECT * FROM users',
      proposedSql: 'SELECT id FROM users',
      originalRange: range,
    }

    // Should not throw
    applyDiff({
      editor: editor,
      state: state,
      finalSql: 'SELECT id FROM users',
      tabId: 'tab-empty',
    })
    expect(useAiStore.getState().tabs['tab-empty']?.attachedContext).toBeUndefined()
  })

  it('updates attachedContext range for multi-line finalSql', () => {
    const range = { startLineNumber: 1, endLineNumber: 1, startColumn: 1, endColumn: 20 }
    useAiStore
      .getState()
      .setAttachedContext('tab-multi', { sql: 'SELECT * FROM users', range: range })

    const editor = makeMockEditor()
    const state: DiffOverlayState = {
      visible: true,
      originalSql: 'SELECT * FROM users',
      proposedSql: 'SELECT\n  id\nFROM users',
      originalRange: range,
    }

    useQueryStore.getState().setTabStatus('tab-multi', 'ai-reviewing')
    applyDiff({
      editor: editor,
      state: state,
      finalSql: 'SELECT\n  id\nFROM users',
      tabId: 'tab-multi',
    })

    const attachedContext = useAiStore.getState().tabs['tab-multi']?.attachedContext
    expect(attachedContext?.sql).toBe('SELECT\n  id\nFROM users')
    expect(attachedContext?.range.endLineNumber).toBe(MULTILINE_END_LINE)
    expect(attachedContext?.range.endColumn).toBe('FROM users'.length + 1)
  })
})
