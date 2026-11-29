import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MonacoEditorWrapper } from '../../../../components/query-editor/MonacoEditorWrapper'
import { useQueryStore } from '../../../../stores/query-store'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import {
  SAVED_CURSOR_LINE,
  SAVED_CURSOR_COLUMN,
  mockEditorInstance,
  mockEditorComponent,
  setUpMonacoEditorWrapperTest,
} from './test-helpers'

beforeEach(() => {
  setUpMonacoEditorWrapperTest()
})

describe('MonacoEditorWrapper', () => {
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
})
