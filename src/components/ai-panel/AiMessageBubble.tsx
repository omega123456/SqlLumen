import { MarkdownRenderer } from './markdown-renderer'
import { StreamingCursor } from './StreamingCursor'
import { ThinkingBlock } from './ThinkingBlock'

export type AiMessageRole = 'user' | 'assistant'

export interface AiMessageBubbleProps {
  role: AiMessageRole
  content: string
  thinking?: string
  isStreaming?: boolean
  onTriggerDiff?: (sql: string) => void
}

export function AiMessageBubble({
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

  return (
    <div
      className="max-w-full self-stretch text-body wrap-break-word text-light-on-surface dark:text-dark-on-surface"
      data-testid="ai-message-assistant"
    >
      {thinking && <ThinkingBlock content={thinking} isStreaming={isStreaming} />}
      <div>
        <MarkdownRenderer
          content={content}
          onTriggerDiff={onTriggerDiff}
          showDiffButton={Boolean(onTriggerDiff)}
        />
        {isStreaming && !thinking && <StreamingCursor />}
      </div>
    </div>
  )
}
