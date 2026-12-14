import { useCallback, useEffect, useRef, type RefObject } from 'react'
import type * as MonacoType from 'monaco-editor'
import { useAssistantStore } from '../../../stores/ai-store/sessions'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { WORKSPACE_LAYOUT_EVENT } from '../../../lib/workspace-layout-events'

type EditorRef = RefObject<MonacoType.editor.IStandaloneCodeEditor | null>

interface EditorTabSurface {
  tabId: string
  isActive: boolean
  editorRef: EditorRef
}

const ACTIVE_ASSISTANT_INPUT_SELECTOR =
  '[data-testid="active-connection-workspace"] [data-testid="ai-chat-textarea"]'

function focusAiChatInput(): void {
  document.querySelector<HTMLElement>(ACTIVE_ASSISTANT_INPUT_SELECTOR)?.focus()
}

function useRelayoutOnWorkspaceChanges({ isActive, editorRef }: EditorTabSurface) {
  const assistantPane = useAssistantStore((state) => state.pane)
  useEffect(() => {
    if (!isActive) return
    editorRef.current?.layout()
  }, [isActive, assistantPane, editorRef])

  useEffect(() => {
    const onWorkspaceResize = () => {
      if (!isActive) return
      editorRef.current?.layout()
    }
    window.addEventListener(WORKSPACE_LAYOUT_EVENT, onWorkspaceResize)
    return () => {
      window.removeEventListener(WORKSPACE_LAYOUT_EVENT, onWorkspaceResize)
    }
  }, [isActive, editorRef])
}

function useRestoreFocusOnActivation({ tabId, isActive, editorRef }: EditorTabSurface) {
  const lastFocusedSurface = useWorkspaceStore((state) => state.lastFocusedSurfaceByTab[tabId])
  const wasActiveRef = useRef(isActive)
  useEffect(() => {
    if (!isActive) {
      wasActiveRef.current = false
      return
    }
    if (wasActiveRef.current) return
    wasActiveRef.current = true
    if (lastFocusedSurface === 'ai-input') {
      focusAiChatInput()
      return
    }
    editorRef.current?.focus()
  }, [isActive, lastFocusedSurface, tabId, editorRef])
}

export function useEditorLayoutSync(surface: EditorTabSurface) {
  const { tabId, isActive, editorRef } = surface
  const setLastFocusedSurface = useWorkspaceStore((state) => state.setLastFocusedSurface)

  const handleEditorMount = useCallback(
    (editor: MonacoType.editor.IStandaloneCodeEditor) => {
      editorRef.current = editor
      editor.onDidFocusEditorWidget?.(() => setLastFocusedSurface(tabId, 'editor'))
      if (isActive) editor.focus()
    },
    [isActive, setLastFocusedSurface, tabId, editorRef]
  )

  const handleEditorPanelResize = useCallback(() => {
    if (!isActive) return
    editorRef.current?.layout()
  }, [isActive, editorRef])

  useRelayoutOnWorkspaceChanges(surface)
  useRestoreFocusOnActivation(surface)
  return { handleEditorMount, handleEditorPanelResize }
}
