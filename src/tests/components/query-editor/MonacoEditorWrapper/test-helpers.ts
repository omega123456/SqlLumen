import { vi } from 'vitest'
import { useQueryStore } from '../../../../stores/query-store'
import { resetAssistantStore } from '../../../../stores/ai-store/sessions'
import { DEFAULT_SHORTCUTS, useShortcutStore } from '../../../../stores/shortcut-store'
import * as CompletionServiceModule from '../../../../components/query-editor/completion-service'
import * as MonacoEditorReactModule from '@monaco-editor/react'
import {
  createMonacoEditorFake,
  createRichMonacoEditorMock,
  DEFAULT_MONACO_POSITION,
  DEFAULT_MONACO_SELECTION,
  makeFakeMonacoModel,
  MONACO_KEY_CODES,
  MONACO_KEY_MODS,
  spiedFn,
  spyOnEmptySchemaCache,
} from '../../../helpers/monaco-fakes'
import { resetSettingsStore } from '../../../helpers/settings-test-utils'

export const MODEL_URI_ONE = 'inmemory://model/1'
export const MODEL_URI_TWO = 'inmemory://model/2'
export const UPDATED_MODEL_VERSION_ID = 2
export const DEFAULT_FONT_SIZE_PX = 14
export const CUSTOM_FONT_SIZE_PX = 16
export const UPDATED_FONT_SIZE_PX = 18
export const SAVED_CURSOR_LINE = 5
export const SAVED_CURSOR_COLUMN = 10
export const OLD_CONTEXT_END_COLUMN = 12
export const SELECT_ONE_END_COLUMN = 9
export const SHORT_OLD_END_COLUMN = 4
export const SELECT_WORD_END_COLUMN = 7
export const SELECT_42_END_COLUMN = 10
export const F9_KEYBINDING = MONACO_KEY_CODES.F9
export const F12_KEYBINDING = MONACO_KEY_CODES.F12
export const CTRL_CMD_T_KEYBINDING = MONACO_KEY_MODS.CtrlCmd | MONACO_KEY_CODES.KeyT

export const CTRL_CMD_SHIFT_N_KEYBINDING =
  MONACO_KEY_MODS.CtrlCmd | MONACO_KEY_MODS.Shift | MONACO_KEY_CODES.KeyN

export const FIND_REPLACE_KEYBINDINGS = [
  MONACO_KEY_MODS.CtrlCmd | MONACO_KEY_CODES.KeyH,
  MONACO_KEY_MODS.CtrlCmd | MONACO_KEY_MODS.Shift | MONACO_KEY_CODES.KeyR,
  MONACO_KEY_MODS.WinCtrl | MONACO_KEY_CODES.KeyH,
  MONACO_KEY_MODS.WinCtrl | MONACO_KEY_MODS.Shift | MONACO_KEY_CODES.KeyR,
]

export const mockSetTheme = vi.fn()
export const mockDefineTheme = vi.fn()
export const mockCursorPositionDispose = vi.fn()
export const mockOnDidDispose = vi.fn()
export const registeredDisposeHandlers: Array<() => void> = []
export const mockContentChangeDispose = vi.fn()
export const mockSelectionDispose = vi.fn()

export type SelectionChangeHandler = (event: {
  selection: {
    startLineNumber: number
    startColumn: number
    endLineNumber: number
    endColumn: number
  }
}) => void

export interface EditorFakeState {
  modelVersionId: number
  contentChangeHandler: (() => void) | null
  selectionChangeHandler: SelectionChangeHandler | null
}

export const editorFakeState: EditorFakeState = {
  modelVersionId: 1,
  contentChangeHandler: null,
  selectionChangeHandler: null,
}

export const capturedAddCommandHandlers: Record<number, () => void> = {}

export const capturedActions: Record<
  string,
  { id: string; keybindings?: number[]; run: (editor: unknown) => void }
> = {}

export const mockFindReplaceRun = vi.fn()

export function createMockModel(selectedText = '') {
  return makeFakeMonacoModel('SELECT 1', {
    versionId: editorFakeState.modelVersionId,
    selectedText: selectedText,
  })
}

export const mockEditorInstance = createMonacoEditorFake({
  onDidChangeCursorPosition: vi.fn(() => ({ dispose: mockCursorPositionDispose })),
  onDidChangeCursorSelection: vi.fn((handler: SelectionChangeHandler) => {
    editorFakeState.selectionChangeHandler = handler
    return { dispose: mockSelectionDispose }
  }),
  onDidChangeModelContent: vi.fn((handler: () => void) => {
    editorFakeState.contentChangeHandler = handler
    return { dispose: mockContentChangeDispose }
  }),
  onDidDispose: vi.fn((handler: () => void) => {
    mockOnDidDispose(handler)
    registeredDisposeHandlers.push(handler)
  }),
  getModel: vi.fn<() => ReturnType<typeof createMockModel> | null>(() => createMockModel()),
  addCommand: vi.fn((keyCode: number, handler: () => void) => {
    capturedAddCommandHandlers[keyCode] = handler
  }),
  addAction: vi.fn((action: { id: string; run: (editor: unknown) => void }) => {
    capturedActions[action.id] = action
    return { dispose: vi.fn() }
  }),
  getAction: vi.fn((id: string) =>
    id === 'editor.action.startFindReplaceAction' ? { run: mockFindReplaceRun } : null
  ),
})

export const mockEditorComponent = vi.fn()

export function resetMonacoEditorFake() {
  mockSetTheme.mockClear()
  mockDefineTheme.mockClear()
  mockCursorPositionDispose.mockClear()
  mockOnDidDispose.mockClear()
  mockEditorInstance.setPosition.mockClear()
  mockEditorInstance.revealPositionInCenter.mockClear()
  mockEditorInstance.onDidChangeCursorPosition.mockClear()
  mockEditorInstance.onDidChangeCursorSelection.mockClear()
  mockEditorInstance.onDidDispose.mockClear()
  mockEditorInstance.getModel.mockClear()
  mockEditorInstance.getSelection.mockClear()
  mockEditorInstance.addCommand.mockClear()
  mockEditorInstance.updateOptions.mockClear()
  mockEditorInstance.onDidChangeModelContent.mockClear()
  mockContentChangeDispose.mockClear()
  mockSelectionDispose.mockClear()
  mockEditorComponent.mockClear()
  editorFakeState.modelVersionId = 1
  editorFakeState.contentChangeHandler = null
  editorFakeState.selectionChangeHandler = null
  Object.keys(capturedAddCommandHandlers).forEach(
    (key) => delete capturedAddCommandHandlers[Number(key)]
  )
  Object.keys(capturedActions).forEach((key) => delete capturedActions[key])
  mockEditorInstance.addAction.mockClear()
  mockEditorInstance.getPosition.mockClear()
  mockEditorInstance.getPosition.mockImplementation(() => ({ ...DEFAULT_MONACO_POSITION }))
  registeredDisposeHandlers.length = 0
  mockEditorInstance.getModel.mockImplementation(() => createMockModel())
  mockEditorInstance.getSelection.mockImplementation(() => ({ ...DEFAULT_MONACO_SELECTION }))
}

export function setUpMonacoEditorWrapperTest(): void {
  vi.clearAllMocks()
  useQueryStore.setState({ tabs: {} })
  useShortcutStore.setState({
    shortcuts: { ...DEFAULT_SHORTCUTS },
    recordingActionId: null,
    conflictActionId: null,
    _pendingBinding: null,
    _pendingActionId: null,
    _actions: {},
  })
  resetAssistantStore()
  resetSettingsStore({})
  resetMonacoEditorFake()

  vi.spyOn(MonacoEditorReactModule, 'default').mockImplementation(
    createRichMonacoEditorMock({
      editorInstance: mockEditorInstance,
      defineTheme: mockDefineTheme,
      setTheme: mockSetTheme,
      onRenderProps: (props) => mockEditorComponent(props),
    })
  )

  spyOnEmptySchemaCache()

  vi.spyOn(CompletionServiceModule, 'registerModelConnection')
  vi.spyOn(CompletionServiceModule, 'unregisterModelConnection')
  vi.spyOn(CompletionServiceModule, 'getModelConnectionId').mockReturnValue(undefined)
  vi.spyOn(CompletionServiceModule, 'resetModelConnections')
}

export function mockRegisterModelConnection() {
  return spiedFn(CompletionServiceModule, 'registerModelConnection')
}

export function mockUnregisterModelConnection() {
  return spiedFn(CompletionServiceModule, 'unregisterModelConnection')
}
