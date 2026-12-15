import { useEffect, type RefObject } from 'react'
import { clearComposerFocusRequest } from '../../../stores/ai-store/activity'
import { useAssistantStore } from '../../../stores/ai-store/sessions'

export function useComposerFocusRequest(
  connectionId: string,
  textareaRef: RefObject<HTMLTextAreaElement | null>
): void {
  const isRequested = useAssistantStore(
    (state) => state.pane.composerFocusConnection === connectionId
  )
  useEffect(() => {
    if (!isRequested) return
    textareaRef.current?.focus()
    clearComposerFocusRequest()
  }, [isRequested, textareaRef])
}
