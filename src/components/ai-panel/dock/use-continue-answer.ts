import { useCallback, useRef } from 'react'
import { askQuestion, useAssistantStore, type ChatOutcome } from '../../../stores/ai-store/sessions'
import { isVisibleOutcome } from './dock-model'
import { outcomeNotice } from './outcome-notices'

export const CONTINUE_QUESTION = 'Continue from where you stopped.'

function canContinue(outcome: ChatOutcome | undefined): boolean {
  if (!isVisibleOutcome(outcome)) return false
  return outcomeNotice(outcome).actions.includes('continue')
}

export function useContinueAnswer(connectionId: string, chatId: string | null) {
  const pendingFocus = useRef<string | null>(null)
  const continueAnswer = async () => {
    if (!chatId) return
    if (!canContinue(useAssistantStore.getState().outcomes[chatId])) return
    pendingFocus.current = chatId
    const started = await askQuestion({
      connectionId: connectionId,
      chatId: chatId,
      question: CONTINUE_QUESTION,
      keepsDraft: true,
    })
    if (!started) pendingFocus.current = null
  }
  const focusLiveStatus = useCallback(
    (status: HTMLElement | null) => {
      const pendingForChat = pendingFocus.current === chatId
      if (!status) return
      if (!pendingForChat) return
      pendingFocus.current = null
      status.focus()
    },
    [chatId]
  )
  return { continueAnswer, focusLiveStatus }
}
