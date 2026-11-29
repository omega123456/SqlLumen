import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { requireDefined } from '../../helpers/assertion-utils'
import { MonacoEditorWrapper } from '../../../components/query-editor/MonacoEditorWrapper'
import { useQueryStore } from '../../../stores/query-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { useAiStore } from '../../../stores/ai-store'
import { useFavoritesStore } from '../../../stores/favorites-store'
import { DEFAULT_SHORTCUTS, useShortcutStore } from '../../../stores/shortcut-store'
import * as CompletionServiceModule from '../../../components/query-editor/completion-service'
import * as MonacoEditorReactModule from '@monaco-editor/react'
import {
  clearSemanticHighlightingStatus,
  markSemanticHighlightingApplied,
} from '../../../components/query-editor/semantic-highlighting/semantic-highlighting-status'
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
} from '../../helpers/monaco-fakes'
import { resetSettingsStore } from '../../helpers/settings-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'

const MODEL_URI_ONE = 'inmemory://model/1'
const MODEL_URI_TWO = 'inmemory://model/2'
const UPDATED_MODEL_VERSION_ID = 2
const DEFAULT_FONT_SIZE_PX = 14
const CUSTOM_FONT_SIZE_PX = 16
const UPDATED_FONT_SIZE_PX = 18
const SAVED_CURSOR_LINE = 5
const SAVED_CURSOR_COLUMN = 10
const OLD_CONTEXT_END_COLUMN = 12
const SELECT_ONE_END_COLUMN = 9
const SHORT_OLD_END_COLUMN = 4
const SELECT_WORD_END_COLUMN = 7
const SELECT_42_END_COLUMN = 10

const F9_KEYBINDING = MONACO_KEY_CODES.F9
const F12_KEYBINDING = MONACO_KEY_CODES.F12
const CTRL_CMD_T_KEYBINDING = MONACO_KEY_MODS.CtrlCmd | MONACO_KEY_CODES.KeyT
const CTRL_CMD_SHIFT_N_KEYBINDING =
  MONACO_KEY_MODS.CtrlCmd | MONACO_KEY_MODS.Shift | MONACO_KEY_CODES.KeyN
const FIND_REPLACE_KEYBINDINGS = [
  MONACO_KEY_MODS.CtrlCmd | MONACO_KEY_CODES.KeyH,
  MONACO_KEY_MODS.CtrlCmd | MONACO_KEY_MODS.Shift | MONACO_KEY_CODES.KeyR,
  MONACO_KEY_MODS.WinCtrl | MONACO_KEY_CODES.KeyH,
  MONACO_KEY_MODS.WinCtrl | MONACO_KEY_MODS.Shift | MONACO_KEY_CODES.KeyR,
]

const mockSetTheme = vi.fn()
const mockDefineTheme = vi.fn()
const mockCursorPositionDispose = vi.fn()
const mockOnDidDispose = vi.fn()
const registeredDisposeHandlers: Array<() => void> = []
let mockModelVersionId = 1
const mockContentChangeDispose = vi.fn()
const mockSelectionDispose = vi.fn()
let capturedContentChangeHandler: (() => void) | null = null
let capturedSelectionChangeHandler:
  | ((event: {
      selection: {
        startLineNumber: number
        startColumn: number
        endLineNumber: number
        endColumn: number
      }
    }) => void)
  | null = null
const capturedAddCommandHandlers: Record<number, () => void> = {}
const capturedActions: Record<
  string,
  { id: string; keybindings?: number[]; run: (editor: unknown) => void }
> = {}
const mockFindReplaceRun = vi.fn()

function createMockModel(selectedText = '') {
  return makeFakeMonacoModel('SELECT 1', {
    versionId: mockModelVersionId,
    selectedText: selectedText,
  })
}

const mockEditorInstance = createMonacoEditorFake({
  onDidChangeCursorPosition: vi.fn(() => ({ dispose: mockCursorPositionDispose })),
  onDidChangeCursorSelection: vi.fn(
    (
      handler: (event: {
        selection: {
          startLineNumber: number
          startColumn: number
          endLineNumber: number
          endColumn: number
        }
      }) => void
    ) => {
      capturedSelectionChangeHandler = handler
      return { dispose: mockSelectionDispose }
    }
  ),
  onDidChangeModelContent: vi.fn((handler: () => void) => {
    capturedContentChangeHandler = handler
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

const mockEditorComponent = vi.fn()

function resetMonacoEditorFake() {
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
  capturedContentChangeHandler = null
  capturedSelectionChangeHandler = null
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

beforeEach(() => {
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
  useAiStore.setState({ tabs: {} })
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
})

function mockRegisterModelConnection() {
  return spiedFn(CompletionServiceModule, 'registerModelConnection')
}
function mockUnregisterModelConnection() {
  return spiedFn(CompletionServiceModule, 'unregisterModelConnection')
}

describe('MonacoEditorWrapper', () => {
  it('renders the editor container', () => {
    render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    expect(screen.getByTestId('monaco-editor-wrapper')).toBeInTheDocument()
  })

  it('renders with initial content from query store', () => {
    useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 1 FROM t')
    render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    const editor = screen.getByTestId('monaco-editor')
    expect(editor).toHaveValue('SELECT 1 FROM t')
  })

  it('renders with empty content when tab has no state', () => {
    render(<MonacoEditorWrapper tabId="tab-nonexistent" connectionId={TEST_CONNECTION_ID} />)
    const editor = screen.getByTestId('monaco-editor')
    expect(editor).toHaveValue('')
  })

  it('registers Monaco themes when monaco is available', () => {
    render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    // registerMonacoThemes should have been called via the effect
    expect(mockDefineTheme).toHaveBeenCalledWith('precision-studio-dark', expect.any(Object))
    expect(mockDefineTheme).toHaveBeenCalledWith('precision-studio-light', expect.any(Object))
  })

  it('sets Monaco theme based on current app theme', () => {
    render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    // Should have called setTheme at least once via the effect
    expect(mockSetTheme).toHaveBeenCalled()
  })

  it('updates query store when editor content changes', () => {
    useQueryStore.getState().setContent(TEST_TAB_ID, '')
    render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    const editor = screen.getByTestId('monaco-editor')
    fireEvent.change(editor, { target: { value: 'NEW CONTENT' } })
    expect(useQueryStore.getState().tabs[TEST_TAB_ID]?.content).toBe('NEW CONTENT')
  })

  it('calls onMount callback when provided', () => {
    const onMount = vi.fn()
    render(
      <MonacoEditorWrapper
        tabId={TEST_TAB_ID}
        connectionId={TEST_CONNECTION_ID}
        onMount={onMount}
      />
    )
    expect(onMount).toHaveBeenCalledWith(mockEditorInstance)
  })

  it('registers model-connection mapping when connectionId is provided', () => {
    render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    expect(mockRegisterModelConnection()).toHaveBeenCalledWith({
      uri: MODEL_URI_ONE,
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      tabType: 'query-editor',
    })
  })

  it('does not register model-connection mapping when connectionId is not provided', () => {
    render(<MonacoEditorWrapper tabId={TEST_TAB_ID} />)
    expect(mockRegisterModelConnection()).not.toHaveBeenCalled()
  })

  it('unregisters model-connection mapping on editor dispose', () => {
    render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    expect(mockOnDidDispose).toHaveBeenCalledExactlyOnceWith(expect.any(Function))
    const handleDispose = registeredDisposeHandlers[0]
    handleDispose()

    expect(mockUnregisterModelConnection()).toHaveBeenCalledWith(MODEL_URI_ONE)
  })

  it('disposes the cursor listener when the editor is disposed', () => {
    render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    expect(mockOnDidDispose).toHaveBeenCalledExactlyOnceWith(expect.any(Function))
    const handleDispose = registeredDisposeHandlers[0]
    handleDispose()

    expect(mockCursorPositionDispose).toHaveBeenCalledExactlyOnceWith()
  })

  it('registers one cursor listener per mount', () => {
    const firstRender = render(
      <MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />
    )
    expect(mockEditorInstance.onDidChangeCursorPosition).toHaveBeenCalledExactlyOnceWith(
      expect.any(Function)
    )

    firstRender.unmount()
    registeredDisposeHandlers[0]?.()

    render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    expect(mockEditorInstance.onDidChangeCursorPosition.mock.calls).toEqual([
      [expect.any(Function)],
      [expect.any(Function)],
    ])
    expect(mockCursorPositionDispose).toHaveBeenCalledExactlyOnceWith()
  })

  it('renders without connectionId (backward compat)', () => {
    render(<MonacoEditorWrapper tabId={TEST_TAB_ID} />)
    expect(screen.getByTestId('monaco-editor-wrapper')).toBeInTheDocument()
  })

  it('passes language="mysql" to the Editor component', () => {
    render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    expect(mockEditorComponent).toHaveBeenCalled()
    const props = mockEditorComponent.mock.calls[0][0]
    expect(props.language).toBe('mysql')
  })

  it('enables semantic highlighting', () => {
    render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    const lastCall = mockEditorComponent.mock.calls[mockEditorComponent.mock.calls.length - 1]
    const props = lastCall[0]
    expect(props.options['semanticHighlighting.enabled']).toBe(true)
  })

  it('marks the wrapper ready once semantic tokens arrive for its model version', () => {
    render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    const wrapper = screen.getByTestId('monaco-editor-wrapper')
    expect(wrapper).toHaveAttribute('data-semantic-highlighting', 'pending')

    act(() => markSemanticHighlightingApplied({ uri: MODEL_URI_TWO, versionId: 1 }))
    expect(wrapper).toHaveAttribute('data-semantic-highlighting', 'pending')

    act(() => markSemanticHighlightingApplied({ uri: MODEL_URI_ONE, versionId: 1 }))
    expect(wrapper).toHaveAttribute('data-semantic-highlighting', 'ready')

    mockModelVersionId = UPDATED_MODEL_VERSION_ID
    act(() =>
      markSemanticHighlightingApplied({ uri: MODEL_URI_TWO, versionId: UPDATED_MODEL_VERSION_ID })
    )
    expect(wrapper).toHaveAttribute('data-semantic-highlighting', 'pending')

    act(() =>
      markSemanticHighlightingApplied({ uri: MODEL_URI_ONE, versionId: UPDATED_MODEL_VERSION_ID })
    )
    expect(wrapper).toHaveAttribute('data-semantic-highlighting', 'ready')

    act(() => clearSemanticHighlightingStatus(MODEL_URI_ONE))
    expect(wrapper).toHaveAttribute('data-semantic-highlighting', 'pending')
    act(() => clearSemanticHighlightingStatus(MODEL_URI_ONE))
    expect(wrapper).toHaveAttribute('data-semantic-highlighting', 'pending')
    clearSemanticHighlightingStatus(MODEL_URI_TWO)
    mockModelVersionId = 1
  })

  it('stays pending when the editor has no model', () => {
    mockEditorInstance.getModel.mockReturnValue(null)
    render(<MonacoEditorWrapper tabId={TEST_TAB_ID} />)
    expect(screen.getByTestId('monaco-editor-wrapper')).toHaveAttribute(
      'data-semantic-highlighting',
      'pending'
    )
  })

  it('enables fixedOverflowWidgets so suggest popup is not clipped by container', () => {
    render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    const lastCall = mockEditorComponent.mock.calls[mockEditorComponent.mock.calls.length - 1]
    const props = lastCall[0]
    expect(props.options.fixedOverflowWidgets).toBe(true)
  })

  it('unregisters model-connection using captured URI even when getModel returns null on dispose', () => {
    render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    // Verify initial registration used the correct URI
    expect(mockRegisterModelConnection()).toHaveBeenCalledWith({
      uri: 'inmemory://model/1',
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      tabType: 'query-editor',
    })

    // Simulate the model being disposed before our handler runs
    // (getModel returns null when Monaco has already cleaned up)
    mockEditorInstance.getModel.mockReturnValue(null)

    // Trigger the dispose handler
    const handleDispose = registeredDisposeHandlers[0]
    handleDispose()

    // Should still unregister using the captured URI from mount time
    expect(mockUnregisterModelConnection()).toHaveBeenCalledWith('inmemory://model/1')
  })

  // -----------------------------------------------------------------------
  // Override prop tests (used by object-editor)
  // -----------------------------------------------------------------------

  describe('override props', () => {
    it('uses override value instead of query-store content when value prop is provided', () => {
      useQueryStore.getState().setContent(TEST_TAB_ID, 'store content')
      render(
        <MonacoEditorWrapper
          tabId={TEST_TAB_ID}
          connectionId={TEST_CONNECTION_ID}
          value="override content"
        />
      )
      const editor = screen.getByTestId('monaco-editor')
      expect(editor).toHaveValue('override content')
    })

    it('calls override onChange instead of query-store setContent', () => {
      const onChange = vi.fn()
      render(
        <MonacoEditorWrapper
          tabId={TEST_TAB_ID}
          connectionId={TEST_CONNECTION_ID}
          value="initial"
          onChange={onChange}
        />
      )
      const editor = screen.getByTestId('monaco-editor')
      fireEvent.change(editor, { target: { value: 'new value' } })
      expect(onChange).toHaveBeenCalledWith('new value')
      // Query store should NOT have been updated
      expect(useQueryStore.getState().tabs[TEST_TAB_ID]?.content ?? '').toBe('')
    })

    it('skips cursor position restore when value prop is provided', () => {
      useQueryStore.getState().setContent(TEST_TAB_ID, '')
      useQueryStore.getState().setCursorPosition(TEST_TAB_ID, {
        lineNumber: SAVED_CURSOR_LINE,
        column: SAVED_CURSOR_COLUMN,
      })

      render(
        <MonacoEditorWrapper
          tabId={TEST_TAB_ID}
          connectionId={TEST_CONNECTION_ID}
          value="override"
        />
      )

      expect(mockEditorInstance.setPosition).not.toHaveBeenCalled()
    })

    it('skips cursor position tracking when value prop is provided', () => {
      render(
        <MonacoEditorWrapper
          tabId={TEST_TAB_ID}
          connectionId={TEST_CONNECTION_ID}
          value="override"
        />
      )

      expect(mockEditorInstance.onDidChangeCursorPosition).not.toHaveBeenCalled()
      expect(mockEditorInstance.onDidChangeCursorSelection).toHaveBeenCalledExactlyOnceWith(
        expect.any(Function)
      )
    })

    it('uses override readOnly prop instead of status-based computation', () => {
      render(
        <MonacoEditorWrapper
          tabId={TEST_TAB_ID}
          connectionId={TEST_CONNECTION_ID}
          readOnly={true}
        />
      )
      const lastCall = mockEditorComponent.mock.calls[mockEditorComponent.mock.calls.length - 1]
      const props = lastCall[0]
      expect(props.options.readOnly).toBe(true)
    })

    it('uses override readOnly=false even when status is running', () => {
      // Set status to running in query store
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: {
            ...useQueryStore.getState().getTabState(TEST_TAB_ID),
            tabStatus: 'running',
          },
        },
      })

      render(
        <MonacoEditorWrapper
          tabId={TEST_TAB_ID}
          connectionId={TEST_CONNECTION_ID}
          readOnly={false}
        />
      )
      const lastCall = mockEditorComponent.mock.calls[mockEditorComponent.mock.calls.length - 1]
      const props = lastCall[0]
      expect(props.options.readOnly).toBe(false)
    })

    it('falls back to query-store content when value prop is not provided', () => {
      useQueryStore.getState().setContent(TEST_TAB_ID, 'store content')
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
      const editor = screen.getByTestId('monaco-editor')
      expect(editor).toHaveValue('store content')
    })

    it('falls back to query-store setContent when onChange is not provided', () => {
      useQueryStore.getState().setContent(TEST_TAB_ID, '')
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
      const editor = screen.getByTestId('monaco-editor')
      fireEvent.change(editor, { target: { value: 'NEW CONTENT' } })
      expect(useQueryStore.getState().tabs[TEST_TAB_ID]?.content).toBe('NEW CONTENT')
    })
  })

  // -----------------------------------------------------------------------
  // AI pending overlay tests
  // -----------------------------------------------------------------------

  describe('ai pending overlay', () => {
    it('shows ai-pending-overlay when status is ai-pending', () => {
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: {
            ...useQueryStore.getState().getTabState(TEST_TAB_ID),
            tabStatus: 'ai-pending',
          },
        },
      })

      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
      expect(screen.getByTestId('ai-pending-overlay')).toBeInTheDocument()
    })

    it('shows ai-pending-overlay when status is ai-reviewing', () => {
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: {
            ...useQueryStore.getState().getTabState(TEST_TAB_ID),
            tabStatus: 'ai-reviewing',
          },
        },
      })

      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
      expect(screen.getByTestId('ai-pending-overlay')).toBeInTheDocument()
    })

    it('does not show ai-pending-overlay when status is idle', () => {
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: {
            ...useQueryStore.getState().getTabState(TEST_TAB_ID),
            tabStatus: 'idle',
          },
        },
      })

      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
      expect(screen.queryByTestId('ai-pending-overlay')).not.toBeInTheDocument()
    })

    it('does not show ai-pending-overlay when status is running', () => {
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: {
            ...useQueryStore.getState().getTabState(TEST_TAB_ID),
            tabStatus: 'running',
          },
        },
      })

      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
      expect(screen.queryByTestId('ai-pending-overlay')).not.toBeInTheDocument()
    })

    it('does not show ai-pending-overlay when overrideReadOnly is set', () => {
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: {
            ...useQueryStore.getState().getTabState(TEST_TAB_ID),
            tabStatus: 'ai-pending',
          },
        },
      })

      render(
        <MonacoEditorWrapper
          tabId={TEST_TAB_ID}
          connectionId={TEST_CONNECTION_ID}
          readOnly={true}
        />
      )
      expect(screen.queryByTestId('ai-pending-overlay')).not.toBeInTheDocument()
    })
  })

  // -----------------------------------------------------------------------
  // Settings integration tests
  // -----------------------------------------------------------------------

  describe('settings integration', () => {
    it('registers F9, F12, and CtrlCmd+T keybindings via addCommand on mount', () => {
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
      expect(mockEditorInstance.addCommand.mock.calls).toEqual([
        [F9_KEYBINDING, expect.any(Function)],
        [F12_KEYBINDING, expect.any(Function)],
        [CTRL_CMD_T_KEYBINDING, expect.any(Function)],
      ])
    })

    it('applies default editor settings to Monaco options', () => {
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
      const lastCall = mockEditorComponent.mock.calls[mockEditorComponent.mock.calls.length - 1]
      const props = lastCall[0]
      expect(props.options.fontFamily).toContain('JetBrains Mono')
      expect(props.options.fontSize).toBe(DEFAULT_FONT_SIZE_PX)
    })

    it('applies custom editor settings from settings store', () => {
      useSettingsStore.setState({
        settings: {
          'editor.fontFamily': 'Fira Code',
          'editor.fontSize': String(CUSTOM_FONT_SIZE_PX),
          'editor.lineHeight': '2.0',
          'editor.wordWrap': 'true',
          'editor.minimap': 'true',
          'editor.lineNumbers': 'false',
        },
      })

      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
      const lastCall = mockEditorComponent.mock.calls[mockEditorComponent.mock.calls.length - 1]
      const props = lastCall[0]
      expect(props.options.fontFamily).toContain('Fira Code')
      expect(props.options.fontSize).toBe(CUSTOM_FONT_SIZE_PX)
      expect(props.options.wordWrap).toBe('on')
      expect(props.options.minimap).toEqual({ enabled: true })
      expect(props.options.lineNumbers).toBe('off')
    })

    it('keeps the options reference stable across unrelated re-renders', () => {
      useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 1')
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
      const lastOptions = () =>
        mockEditorComponent.mock.calls[mockEditorComponent.mock.calls.length - 1][0].options
      const initialOptions = lastOptions()

      act(() => {
        useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 2')
      })
      expect(screen.getByTestId('monaco-editor')).toHaveValue('SELECT 2')
      expect(lastOptions()).toBe(initialOptions)

      act(() => {
        useSettingsStore.setState({
          settings: { 'editor.fontSize': String(UPDATED_FONT_SIZE_PX) },
        })
      })
      expect(lastOptions()).not.toBe(initialOptions)
      expect(lastOptions().fontSize).toBe(UPDATED_FONT_SIZE_PX)
    })

    it('registers the current shortcut-store binding for new-query-tab', () => {
      useShortcutStore.setState({
        shortcuts: {
          ...DEFAULT_SHORTCUTS,
          'new-query-tab': { key: 'N', modifiers: ['ctrl', 'shift'] },
        },
      })

      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      expect(mockEditorInstance.addCommand).toHaveBeenCalledWith(
        CTRL_CMD_SHIFT_N_KEYBINDING,
        expect.any(Function)
      )
      expect(capturedAddCommandHandlers[CTRL_CMD_SHIFT_N_KEYBINDING]).toBeDefined()
      expect(capturedAddCommandHandlers[CTRL_CMD_T_KEYBINDING]).toBeUndefined()
    })

    it('re-registers Monaco shortcuts when shortcut settings change', () => {
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
      expect(mockEditorInstance.addCommand.mock.calls.map(([keyCode]) => keyCode)).toEqual([
        F9_KEYBINDING,
        F12_KEYBINDING,
        CTRL_CMD_T_KEYBINDING,
      ])

      act(() => {
        useShortcutStore.setState({
          shortcuts: {
            ...DEFAULT_SHORTCUTS,
            'new-query-tab': { key: 'N', modifiers: ['ctrl', 'shift'] },
          },
        })
      })

      expect(mockEditorInstance.addCommand.mock.calls.map(([keyCode]) => keyCode)).toEqual([
        F9_KEYBINDING,
        F12_KEYBINDING,
        CTRL_CMD_T_KEYBINDING,
        F9_KEYBINDING,
        F12_KEYBINDING,
        CTRL_CMD_SHIFT_N_KEYBINDING,
      ])
      expect(capturedAddCommandHandlers[CTRL_CMD_SHIFT_N_KEYBINDING]).toBeDefined()
    })
  })

  describe('onDidChangeModelContent callback', () => {
    it('does not rewrite unchanged selected text on plain typing', () => {
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      const beforeTabState = useQueryStore.getState().tabs[TEST_TAB_ID]
      const onContentChange = requireDefined(capturedContentChangeHandler, 'contentChangeHandler')
      act(() => {
        onContentChange()
        onContentChange()
      })

      expect(useQueryStore.getState().tabs[TEST_TAB_ID]).toBe(beforeTabState)
    })

    it('updates AI attached context when content changes and context exists', () => {
      useAiStore.getState().setAttachedContext(TEST_TAB_ID, {
        sql: 'old content',
        range: {
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: OLD_CONTEXT_END_COLUMN,
        },
      })

      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      requireDefined(capturedContentChangeHandler, 'contentChangeHandler')()

      const attachedContext = requireDefined(
        useAiStore.getState().tabs[TEST_TAB_ID]?.attachedContext,
        'attachedContext'
      )
      expect(attachedContext.sql).toBe('SELECT 1')
      expect(attachedContext.range).toEqual({
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: 1,
        endColumn: SELECT_ONE_END_COLUMN,
      })
    })

    it('does not update AI context when no attached context exists', () => {
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      requireDefined(capturedContentChangeHandler, 'contentChangeHandler')()

      const attachedContext = useAiStore.getState().tabs[TEST_TAB_ID]?.attachedContext
      expect(attachedContext).toBeFalsy()
    })

    it('handles null model gracefully during AI context update', () => {
      useAiStore.getState().setAttachedContext(TEST_TAB_ID, {
        sql: 'old',
        range: {
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: SHORT_OLD_END_COLUMN,
        },
      })

      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      mockEditorInstance.getModel.mockReturnValue(null)

      requireDefined(capturedContentChangeHandler, 'contentChangeHandler')()

      const attachedContext = requireDefined(
        useAiStore.getState().tabs[TEST_TAB_ID]?.attachedContext,
        'attachedContext'
      )
      expect(attachedContext.sql).toBe('old')
    })
  })

  describe('keybinding handlers', () => {
    it('F9 handler dispatches execute-query action through shortcut store', () => {
      const dispatchSpy = vi.spyOn(useShortcutStore.getState(), 'dispatchAction')

      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      expect(capturedAddCommandHandlers[F9_KEYBINDING]).toBeDefined()
      capturedAddCommandHandlers[F9_KEYBINDING]()

      expect(dispatchSpy).toHaveBeenCalledWith('execute-query')
      dispatchSpy.mockRestore()
    })

    it('F12 handler dispatches format-query action through shortcut store', () => {
      const dispatchSpy = vi.spyOn(useShortcutStore.getState(), 'dispatchAction')

      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      expect(capturedAddCommandHandlers[F12_KEYBINDING]).toBeDefined()
      capturedAddCommandHandlers[F12_KEYBINDING]()

      expect(dispatchSpy).toHaveBeenCalledWith('format-query')
      dispatchSpy.mockRestore()
    })

    it('CtrlCmd+T handler dispatches new-query-tab action through shortcut store', () => {
      const dispatchSpy = vi.spyOn(useShortcutStore.getState(), 'dispatchAction')

      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      expect(capturedAddCommandHandlers[CTRL_CMD_T_KEYBINDING]).toBeDefined()
      capturedAddCommandHandlers[CTRL_CMD_T_KEYBINDING]()

      expect(dispatchSpy).toHaveBeenCalledWith('new-query-tab')
      dispatchSpy.mockRestore()
    })

    it('remapped shortcut handler dispatches new-query-tab through shortcut store', () => {
      useShortcutStore.setState({
        shortcuts: {
          ...DEFAULT_SHORTCUTS,
          'new-query-tab': { key: 'N', modifiers: ['ctrl', 'shift'] },
        },
      })

      const dispatchSpy = vi.spyOn(useShortcutStore.getState(), 'dispatchAction')

      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      expect(capturedAddCommandHandlers[CTRL_CMD_SHIFT_N_KEYBINDING]).toBeDefined()
      capturedAddCommandHandlers[CTRL_CMD_SHIFT_N_KEYBINDING]()

      expect(dispatchSpy).toHaveBeenCalledWith('new-query-tab')
      dispatchSpy.mockRestore()
    })
  })

  describe('content change disposable', () => {
    it('disposes the content-change listener when the editor is disposed', () => {
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      const handleDispose = registeredDisposeHandlers[0]
      handleDispose()

      expect(mockContentChangeDispose.mock.calls).toEqual(
        mockEditorInstance.onDidChangeModelContent.mock.calls.map(() => [])
      )
    })

    it('disposes the selection-change listener when the editor is disposed', () => {
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      const handleDispose = registeredDisposeHandlers[0]
      handleDispose()

      expect(mockSelectionDispose.mock.calls).toEqual(
        mockEditorInstance.onDidChangeCursorSelection.mock.calls.map(() => [])
      )
    })
  })

  describe('selection tracking', () => {
    it('stores selected text when Monaco selection changes', () => {
      mockEditorInstance.getModel.mockImplementation(() => createMockModel('SELECT'))

      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      requireDefined(
        capturedSelectionChangeHandler,
        'selectionChangeHandler'
      )({
        selection: {
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: SELECT_WORD_END_COLUMN,
        },
      })

      expect(useQueryStore.getState().tabs[TEST_TAB_ID]?.selectedText).toBe('SELECT')
    })

    it('initializes selected text to empty when nothing is selected', () => {
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      expect(useQueryStore.getState().tabs[TEST_TAB_ID]?.selectedText).toBe('')
    })
  })

  describe('Find and Replace action', () => {
    it('binds Ctrl/Cmd+H and Ctrl/Cmd+Shift+R to the built-in find-replace widget', () => {
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      const action = capturedActions['sqllumen.find-replace']
      expect(action.keybindings).toEqual(FIND_REPLACE_KEYBINDINGS)

      action.run(mockEditorInstance)
      expect(mockFindReplaceRun).toHaveBeenCalledExactlyOnceWith()
    })
  })

  describe('Save as Favorite context-menu action', () => {
    beforeEach(() => {
      useFavoritesStore.setState({ dialogOpen: false, editingFavorite: null })
    })

    it('registers the save-as-favorite action in query-store mode', () => {
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      expect(capturedActions['sqllumen.save-as-favorite']).toBeDefined()
    })

    it('does not register the action in override mode', () => {
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} value="SELECT 1" onChange={() => {}} />)

      expect(capturedActions['sqllumen.save-as-favorite']).toBeUndefined()
    })

    it('opens the favorites dialog pre-populated with the current statement', () => {
      mockEditorInstance.getModel.mockImplementation(() => createMockModel())
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      act(() => {
        capturedActions['sqllumen.save-as-favorite'].run(mockEditorInstance)
      })

      const state = useFavoritesStore.getState()
      expect(state.dialogOpen).toBe(true)
      expect(state.editingFavorite?.sqlText).toBe('SELECT 1')
      expect(state.editingFavorite?.id).toBe(0)
      expect(state.editingFavorite?.connectionId).toBe(TEST_CONNECTION_ID)
    })

    it('pre-populates with the selected text when a selection exists', () => {
      mockEditorInstance.getModel.mockImplementation(() => createMockModel('SELECT 42'))
      mockEditorInstance.getSelection.mockImplementation(() => ({
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: 1,
        endColumn: SELECT_42_END_COLUMN,
      }))
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      act(() => {
        capturedActions['sqllumen.save-as-favorite'].run(mockEditorInstance)
      })

      expect(useFavoritesStore.getState().editingFavorite?.sqlText).toBe('SELECT 42')
    })
  })
})
