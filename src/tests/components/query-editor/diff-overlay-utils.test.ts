import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  buildDiffState,
  applyDiff,
  restoreTabAfterDiff,
  computeUpdatedRange,
  DIFF_OVERLAY_INITIAL,
} from '../../../components/query-editor/diff-overlay-utils'
import type { DiffOverlayState } from '../../../components/query-editor/diff-overlay-utils'
import { resetAssistantStore, useAssistantStore } from '../../../stores/ai-store/sessions'
import { useQueryStore } from '../../../stores/query-store'
import { useToastStore, _resetToastTimeoutsForTests } from '../../../stores/toast-store'
import { requireDefined } from '../../helpers/assertion-utils'
import { silenceConsole } from '../../helpers/console-test-utils'
import { TEST_TAB_ID } from '../../helpers/test-constants'
import type * as MonacoType from 'monaco-editor'
import { FIRST_LINE_RANGE } from './diff-overlay-utils.fixtures'

beforeEach(() => {
  silenceConsole()
  resetAssistantStore()
  useQueryStore.setState({ tabs: {} })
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

  it('rejects applying diff when the editor text changed after comparison opened', () => {
    const editor = makeMockEditor(() => 'SELECT * FROM orders')
    const state: DiffOverlayState = {
      visible: true,
      originalSql: 'SELECT * FROM users',
      proposedSql: 'SELECT id FROM users',
      originalRange: DEFAULT_RANGE,
    }

    const result = applyDiff({ editor: editor, state: state, finalSql: 'SELECT id FROM users' })
    expect(result).toBe(false)
    expect(editor._mockModel.pushEditOperations).not.toHaveBeenCalled()
    expect(useToastStore.getState().toasts).toEqual([
      expect.objectContaining({
        variant: 'error',
        title: 'Could not apply changes',
      }),
    ])
  })
})

describe('restoreTabAfterDiff', () => {
  it('returns true and writes finalSql through model.pushEditOperations, bypassing the read-only ai-reviewing editor', () => {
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
    expect(editor._mockModel.pushEditOperations).toHaveBeenCalledWith(
      [],
      [expect.objectContaining({ text: 'SELECT id, name FROM users WHERE active = 1' })],
      expect.any(Function)
    )
  })

  it('restores query tab status from ai-reviewing back to previous status', () => {
    useQueryStore.getState().setContent('test-tab', 'SELECT 1')
    useQueryStore.getState().setTabStatus('test-tab', 'ai-reviewing')

    restoreTabAfterDiff('test-tab')
    expect(useQueryStore.getState().tabs['test-tab']?.tabStatus).toBe('idle')
  })
})

describe('handleDiffAccept flow — chat attachment range update', () => {
  it('updates chatAttachments sql to finalSql after applyDiff + restoreTabAfterDiff', () => {
    const originalSql = 'SELECT * FROM users'
    const range = FIRST_LINE_RANGE

    useAssistantStore.setState({
      chatAttachments: { 'chat-1': { tabId: TEST_TAB_ID, sql: originalSql, range: range } },
    })

    const finalSql = 'SELECT id, name FROM users WHERE active = 1'
    const editor = makeMockEditor(() => originalSql)
    const state: DiffOverlayState = {
      visible: true,
      originalSql: originalSql,
      proposedSql: 'SELECT id, name FROM users WHERE active = 1',
      originalRange: range,
    }

    useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'ai-reviewing')

    const applied = applyDiff({
      editor: editor,
      state: state,
      finalSql: finalSql,
      tabId: TEST_TAB_ID,
    })
    expect(applied).toBe(true)

    restoreTabAfterDiff(TEST_TAB_ID)

    expect(useAssistantStore.getState().chatAttachments['chat-1']?.sql).toBe(finalSql)
  })
})

describe('computeUpdatedRange', () => {
  it('handles single-line replacement: end col = startColumn + sql.length', () => {
    const range = FIRST_LINE_RANGE
    const result = computeUpdatedRange(range, 'SELECT 1')
    expect(result.startLineNumber).toBe(1)
    expect(result.startColumn).toBe(1)
    expect(result.endLineNumber).toBe(1)
    expect(result.endColumn).toBe(1 + 'SELECT 1'.length)
  })
})

describe('applyDiff — chat attachment sync edge cases', () => {
  it('does NOT create a chat attachment when tab has no attachment set', () => {
    const range = FIRST_LINE_RANGE
    const editor = makeMockEditor()
    const state: DiffOverlayState = {
      visible: true,
      originalSql: 'SELECT * FROM users',
      proposedSql: 'SELECT id FROM users',
      originalRange: range,
    }

    applyDiff({
      editor: editor,
      state: state,
      finalSql: 'SELECT id FROM users',
      tabId: 'tab-empty',
    })
    expect(useAssistantStore.getState().chatAttachments).toEqual({})
  })

  it('updates chat attachment range for multi-line finalSql', () => {
    const range = FIRST_LINE_RANGE
    useAssistantStore.setState({
      chatAttachments: {
        'chat-multi': { tabId: 'tab-multi', sql: 'SELECT * FROM users', range: range },
      },
    })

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

    const attachedContext = useAssistantStore.getState().chatAttachments['chat-multi']
    expect(attachedContext?.sql).toBe('SELECT\n  id\nFROM users')
    expect(attachedContext?.range.endLineNumber).toBe(MULTILINE_END_LINE)
    expect(attachedContext?.range.endColumn).toBe('FROM users'.length + 1)
  })
})
