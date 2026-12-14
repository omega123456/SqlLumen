import { describe, it, expect, beforeEach } from 'vitest'
import { render, act } from '@testing-library/react'
import { requireDefined } from '../../../helpers/assertion-utils'
import { MonacoEditorWrapper } from '../../../../components/query-editor/MonacoEditorWrapper'
import { useQueryStore } from '../../../../stores/query-store'
import { useAssistantStore } from '../../../../stores/ai-store/sessions'
import { attachmentDiffStatus } from '../../../../stores/ai-store/attachments'
import { useFavoritesStore } from '../../../../stores/favorites-store'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import {
  OLD_CONTEXT_END_COLUMN,
  SELECT_WORD_END_COLUMN,
  SELECT_42_END_COLUMN,
  editorFakeState,
  capturedActions,
  createMockModel,
  mockEditorInstance,
  setUpMonacoEditorWrapperTest,
} from './test-helpers'

beforeEach(() => {
  setUpMonacoEditorWrapperTest()
})

describe('MonacoEditorWrapper', () => {
  describe('onDidChangeModelContent callback', () => {
    it('does not rewrite unchanged selected text on plain typing', () => {
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      const beforeTabState = useQueryStore.getState().tabs[TEST_TAB_ID]
      const onContentChange = requireDefined(
        editorFakeState.contentChangeHandler,
        'contentChangeHandler'
      )
      act(() => {
        onContentChange()
        onContentChange()
      })

      expect(useQueryStore.getState().tabs[TEST_TAB_ID]).toBe(beforeTabState)
    })

    it('preserves origin-bound chat attachments unmodified so stale Diff is withheld after edits', () => {
      const original = {
        tabId: TEST_TAB_ID,
        sql: 'old content',
        range: {
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: 1,
          endColumn: OLD_CONTEXT_END_COLUMN,
        },
      }
      useAssistantStore.setState({ chatAttachments: { 'chat-1': original } })

      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      act(() => {
        requireDefined(editorFakeState.contentChangeHandler, 'contentChangeHandler')()
      })

      const stored = useAssistantStore.getState().chatAttachments['chat-1']
      expect(stored).toEqual(original)
      expect(
        attachmentDiffStatus({
          attachment: stored,
          editorContent: 'SELECT 1',
          activeTabId: TEST_TAB_ID,
        })
      ).toBe('changed')
    })
  })

  describe('selection tracking', () => {
    it('stores selected text when Monaco selection changes', () => {
      mockEditorInstance.getModel.mockImplementation(() => createMockModel('SELECT'))

      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      requireDefined(
        editorFakeState.selectionChangeHandler,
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
