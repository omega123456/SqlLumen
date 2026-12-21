import { memo } from 'react'
import { MarkdownRenderer } from './markdown-renderer'
import { StreamingCursor } from './StreamingCursor'
import { ThinkingBlock } from './ThinkingBlock'
import { hasVisibleThinking } from './visible-thinking'

export type AiMessageRole = 'user' | 'assistant'

export interface AiMessageBubbleProps {
  role: AiMessageRole
  content: string
  thinking?: string
  isStreaming?: boolean
  onTriggerDiff?: (sql: string) => void
}

export const AiMessageBubble = memo(function AiMessageBubble({
  role,
  content,
  thinking,
  isStreaming,
  onTriggerDiff,
}: AiMessageBubbleProps) {
  if (role === 'user') {
    return (
      <div
        className="max-w-17/20 self-end rounded-t-overlay rounded-bl-overlay rounded-br-track bg-light-fill-accent-tint px-3 py-2 text-body wrap-break-word whitespace-pre-wrap text-light-on-surface dark:bg-dark-fill-accent-tint dark:text-dark-on-surface"
        data-testid="ai-message-user"
      >
        {content}
      </div>
    )
  }

  const hasContent = content !== ''
  const showsThinking = hasVisibleThinking(thinking)
  const showsTextCursor = Boolean(isStreaming) && !showsThinking
  const showsContentSection = hasContent || showsTextCursor

  return (
    <div
      className="max-w-full self-stretch text-body wrap-break-word text-light-on-surface dark:text-dark-on-surface"
      data-testid="ai-message-assistant"
    >
      {showsThinking && <ThinkingBlock content={thinking ?? ''} isStreaming={isStreaming} />}
      {showsContentSection && (
        <div>
          {hasContent && (
            <MarkdownRenderer
              content={content}
              isStreaming={isStreaming}
              onTriggerDiff={onTriggerDiff}
              showDiffButton={Boolean(onTriggerDiff)}
            />
          )}
          {showsTextCursor && <StreamingCursor />}
        </div>
      )}
    </div>
  )
})
