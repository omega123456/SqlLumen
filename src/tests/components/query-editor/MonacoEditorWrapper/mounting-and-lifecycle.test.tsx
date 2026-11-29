import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { MonacoEditorWrapper } from '../../../../components/query-editor/MonacoEditorWrapper'
import { useQueryStore } from '../../../../stores/query-store'
import {
  clearSemanticHighlightingStatus,
  markSemanticHighlightingApplied,
} from '../../../../components/query-editor/semantic-highlighting/semantic-highlighting-status'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import {
  MODEL_URI_ONE,
  MODEL_URI_TWO,
  UPDATED_MODEL_VERSION_ID,
  mockSetTheme,
  mockDefineTheme,
  mockCursorPositionDispose,
  mockOnDidDispose,
  registeredDisposeHandlers,
  mockContentChangeDispose,
  mockSelectionDispose,
  editorFakeState,
  mockEditorInstance,
  mockEditorComponent,
  setUpMonacoEditorWrapperTest,
  mockRegisterModelConnection,
  mockUnregisterModelConnection,
} from './test-helpers'

beforeEach(() => {
  setUpMonacoEditorWrapperTest()
})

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

    editorFakeState.modelVersionId = UPDATED_MODEL_VERSION_ID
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
    editorFakeState.modelVersionId = 1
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
})
