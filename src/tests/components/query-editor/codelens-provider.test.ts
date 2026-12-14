import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as monaco from 'monaco-editor'
import {
  offsetToLineNumber,
  offsetToColumn,
  handleRunStatement,
  handleAskAi,
  provideCodeLenses,
  onDidChangeEmitter,
} from '../../../components/query-editor/codelens-provider'
import { useQueryStore } from '../../../stores/query-store'
import { resetAssistantStore, useAssistantStore } from '../../../stores/ai-store/sessions'
import { isPaneOpen, setPaneOpen } from '../../../stores/ai-store/activity'
import { useSettingsStore } from '../../../stores/settings-store'
import * as CompletionServiceModule from '../../../components/query-editor/completion-service'
import type { CancellationToken, editor } from 'monaco-editor'
import { silenceConsole } from '../../helpers/console-test-utils'
import { makeMonacoTextModel } from '../../helpers/monaco-fakes'
import { overrideQueryResultCommands } from '../../helpers/query-store-fixtures'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'

const AI_ENABLED_SETTING_KEY = 'ai.enabled'
const SELECT_ONE_SQL = 'SELECT 1'
const WHITESPACE_SQL = '   '
const SECOND_LINE_OFFSET = 2
const SECOND_LINE_NUMBER = 2
const THIRD_LINE_OFFSET = 4
const THIRD_LINE_NUMBER = 3
const THIRD_LINE_START_OFFSET = 6
const MULTILINE_STATEMENT_END_OFFSET = 20
const MULTILINE_END_LINE = 2
const MULTILINE_END_COLUMN = 11
const FIRST_STATEMENT_LINE = 1
const SECOND_STATEMENT_LINE = 3
const THIRD_STATEMENT_LINE = 5

const UNUSED_CANCELLATION_TOKEN: CancellationToken = {
  isCancellationRequested: false,
  onCancellationRequested: vi.fn(),
}

function makeMockModel(content: string): editor.ITextModel {
  return makeMonacoTextModel(content)
}

beforeEach(() => {
  silenceConsole('error')

  overrideQueryResultCommands({
    execute_call_query: () => ({ results: [] }),
    execute_multi_query: () => ({ results: [] }),
  })

  useQueryStore.setState({ tabs: {} })
  resetAssistantStore()

  vi.spyOn(CompletionServiceModule, 'getModelContext').mockReturnValue(undefined)
})

describe('offsetToLineNumber', () => {
  it('returns 1 for offset 0', () => {
    expect(offsetToLineNumber('abc', 0)).toBe(1)
  })

  it('counts newlines', () => {
    const text = 'a\nb\nc'
    expect(offsetToLineNumber(text, 0)).toBe(1)
    expect(offsetToLineNumber(text, SECOND_LINE_OFFSET)).toBe(SECOND_LINE_NUMBER)
    expect(offsetToLineNumber(text, THIRD_LINE_OFFSET)).toBe(THIRD_LINE_NUMBER)
  })
})

describe('offsetToColumn', () => {
  it('handles multiple lines', () => {
    const text = 'ab\ncd\nef'
    expect(offsetToColumn(text, THIRD_LINE_START_OFFSET)).toBe(1)
  })
})

describe('handleRunStatement', () => {
  it('does nothing when tab status is ai-reviewing', () => {
    useQueryStore.getState().setContent(TEST_TAB_ID, SELECT_ONE_SQL)
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'ai-reviewing')
    handleRunStatement({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      statement: { sql: SELECT_ONE_SQL, start: 0, end: SELECT_ONE_SQL.length },
    })
    expect(useQueryStore.getState().tabs[TEST_TAB_ID]?.tabStatus).toBe('ai-reviewing')
  })

  it('does nothing when sql is whitespace-only', () => {
    handleRunStatement({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      statement: { sql: WHITESPACE_SQL, start: 0, end: WHITESPACE_SQL.length },
    })
    expect(useQueryStore.getState().tabs[TEST_TAB_ID]).toBeUndefined()
  })

  it('executes query for valid sql', async () => {
    handleRunStatement({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      statement: { sql: SELECT_ONE_SQL, start: 0, end: SELECT_ONE_SQL.length },
    })
    await vi.waitFor(() => {
      const tabState = useQueryStore.getState().tabs[TEST_TAB_ID]
      expect(tabState?.tabStatus).toBe('success')
    })
  })
})

describe('handleAskAi', () => {
  it('opens the connection AI pane and records the origin-bound attachment', () => {
    handleAskAi({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      statement: { sql: SELECT_ONE_SQL, start: 0, end: SELECT_ONE_SQL.length },
      fullText: SELECT_ONE_SQL,
    })

    expect(isPaneOpen(useAssistantStore.getState(), TEST_CONNECTION_ID)).toBe(true)
    expect(useAssistantStore.getState().pendingAttachments[TEST_CONNECTION_ID]).toEqual({
      tabId: TEST_TAB_ID,
      sql: SELECT_ONE_SQL,
      range: {
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: 1,
        endColumn: SELECT_ONE_SQL.length + 1,
      },
    })
  })

  it('computes range correctly for multi-line statement with delimiter', () => {
    const text = 'SELECT *\nFROM users;'
    const statement = { sql: 'SELECT *\nFROM users', start: 0, end: MULTILINE_STATEMENT_END_OFFSET }

    handleAskAi({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      statement: statement,
      fullText: text,
    })

    const attachedContext = useAssistantStore.getState().pendingAttachments[TEST_CONNECTION_ID]
    expect(attachedContext).toEqual({
      tabId: TEST_TAB_ID,
      sql: 'SELECT *\nFROM users',
      range: {
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: MULTILINE_END_LINE,
        endColumn: MULTILINE_END_COLUMN,
      },
    })
  })
})

describe('provideCodeLenses', () => {
  it('keeps the pane open and refreshes the pending attachment when already open', () => {
    setPaneOpen(TEST_CONNECTION_ID, true)

    handleAskAi({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      statement: { sql: SELECT_ONE_SQL, start: 0, end: SELECT_ONE_SQL.length },
      fullText: SELECT_ONE_SQL,
    })

    expect(isPaneOpen(useAssistantStore.getState(), TEST_CONNECTION_ID)).toBe(true)
    expect(useAssistantStore.getState().pendingAttachments[TEST_CONNECTION_ID]?.sql).toBe(
      SELECT_ONE_SQL
    )
  })

  it('returns empty lenses when tabType is not query-editor', () => {
    vi.mocked(CompletionServiceModule.getModelContext).mockReturnValue({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      tabType: 'object-editor',
    })

    const result = provideCodeLenses(makeMockModel(SELECT_ONE_SQL), UNUSED_CANCELLATION_TOKEN)
    expect(result.lenses).toEqual([])
  })

  it('returns empty lenses when text is empty', () => {
    vi.mocked(CompletionServiceModule.getModelContext).mockReturnValue({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      tabType: 'query-editor',
    })

    const result = provideCodeLenses(makeMockModel(WHITESPACE_SQL), UNUSED_CANCELLATION_TOKEN)
    expect(result.lenses).toEqual([])
  })

  it('returns Run lens for a single statement when AI is disabled', () => {
    vi.mocked(CompletionServiceModule.getModelContext).mockReturnValue({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      tabType: 'query-editor',
    })
    useSettingsStore.setState({
      settings: { ...useSettingsStore.getState().settings, [AI_ENABLED_SETTING_KEY]: 'false' },
    })

    const result = provideCodeLenses(makeMockModel(SELECT_ONE_SQL), UNUSED_CANCELLATION_TOKEN)
    expect(result.lenses.map((lens) => lens.command?.title)).toEqual([
      expect.stringContaining('Run'),
    ])
  })

  it('puts one Run lens on the first code line of each statement after a trailing comment', () => {
    vi.mocked(CompletionServiceModule.getModelContext).mockReturnValue({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      tabType: 'query-editor',
    })
    useSettingsStore.setState({
      settings: { ...useSettingsStore.getState().settings, [AI_ENABLED_SETTING_KEY]: 'false' },
    })
    const text = 'SELECT 1; # first\n\nSELECT 2; -- second\n\nSELECT 3; /* end */'
    vi.mocked(monaco.Range).mockClear()

    const result = provideCodeLenses(makeMockModel(text), UNUSED_CANCELLATION_TOKEN)

    const lensLines = vi.mocked(monaco.Range).mock.calls.map(([startLineNumber]) => startLineNumber)
    expect(result.lenses.map((lens) => lens.command?.title)).toEqual([
      expect.stringContaining('Run'),
      expect.stringContaining('Run'),
      expect.stringContaining('Run'),
    ])
    expect(lensLines).toEqual([FIRST_STATEMENT_LINE, SECOND_STATEMENT_LINE, THIRD_STATEMENT_LINE])
  })

  it('returns Run and Ask AI lenses when AI is enabled', () => {
    vi.mocked(CompletionServiceModule.getModelContext).mockReturnValue({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      tabType: 'query-editor',
    })
    useSettingsStore.setState({
      settings: { ...useSettingsStore.getState().settings, [AI_ENABLED_SETTING_KEY]: 'true' },
    })

    const result = provideCodeLenses(makeMockModel(SELECT_ONE_SQL), UNUSED_CANCELLATION_TOKEN)
    expect(result.lenses.map((lens) => lens.command?.title)).toEqual([
      expect.stringContaining('Run'),
      expect.stringContaining('Ask AI'),
    ])
  })

  it('lenses have a dispose function', () => {
    vi.mocked(CompletionServiceModule.getModelContext).mockReturnValue({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      tabType: 'query-editor',
    })

    const result = provideCodeLenses(makeMockModel(SELECT_ONE_SQL), UNUSED_CANCELLATION_TOKEN)
    expect(typeof result.dispose).toBe('function')
    result.dispose?.()
  })
})

describe('global command registration', () => {
  it('registers Run and Ask AI commands via monaco.editor.registerCommand', async () => {
    const monacoModule = await import('monaco-editor')
    const registerCommand = vi.mocked(monacoModule.editor.registerCommand)

    expect(registerCommand).toHaveBeenCalledWith('sqllumen.codelens.run', expect.any(Function))
    expect(registerCommand).toHaveBeenCalledWith('sqllumen.codelens.askAi', expect.any(Function))
  })
})

describe('ai.enabled subscription', () => {
  it('fires the CodeLens change event only when ai.enabled flips', () => {
    const initial = useSettingsStore.getState().getSetting(AI_ENABLED_SETTING_KEY) === 'true'
    const fireSpy = vi.mocked(onDidChangeEmitter.fire)
    const expectedProvider = expect.objectContaining({ provideCodeLenses: provideCodeLenses })
    fireSpy.mockClear()

    useSettingsStore.setState({
      settings: {
        ...useSettingsStore.getState().settings,
        [AI_ENABLED_SETTING_KEY]: String(!initial),
      },
    })
    expect(fireSpy.mock.calls).toEqual([[expectedProvider]])

    useSettingsStore.setState({
      settings: { ...useSettingsStore.getState().settings, 'editor.fontSize': '15' },
    })
    expect(fireSpy.mock.calls).toEqual([[expectedProvider]])

    useSettingsStore.setState({
      settings: {
        ...useSettingsStore.getState().settings,
        [AI_ENABLED_SETTING_KEY]: String(initial),
      },
    })
    expect(fireSpy.mock.calls).toEqual([[expectedProvider], [expectedProvider]])
  })
})
