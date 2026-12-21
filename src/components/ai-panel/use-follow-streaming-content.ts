import { useLayoutEffect } from 'react'
import {
  useStickToBottom,
  type ScrollToBottomOptions,
  type StickToBottomOptions,
} from 'use-stick-to-bottom'

const FOLLOW_STREAM: StickToBottomOptions = { initial: 'instant', resize: 'instant' }

const STAY_IN_PLACE: StickToBottomOptions = { initial: false, resize: 'instant' }

const JUMP_TO_LATEST: ScrollToBottomOptions = { animation: 'instant', ignoreEscapes: true }

export function useFollowStreamingContent(followsStream: boolean) {
  const { scrollRef, contentRef, scrollToBottom, stopScroll } = useStickToBottom(
    followsStream ? FOLLOW_STREAM : STAY_IN_PLACE
  )

  useLayoutEffect(() => {
    if (!followsStream) return
    scrollToBottom(JUMP_TO_LATEST)
    return stopScroll
  }, [followsStream, scrollToBottom, stopScroll])

  return { scrollRef, contentRef }
}
