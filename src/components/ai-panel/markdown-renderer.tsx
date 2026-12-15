import { createContext, memo, useContext, useMemo, type ComponentPropsWithoutRef } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import type { Components } from 'react-markdown'
import { joinClassNames } from '../../lib/class-names'
import { AiCodeBlock } from './AiCodeBlock'
import { INLINE_CODE_CLASSES, MARKDOWN_ELEMENTS } from './markdown-elements'
import { splitStreamingMarkdownBlocks } from './markdown-streaming-blocks'

type RehypeTransformer = ReturnType<typeof rehypeHighlight>
let cachedHighlightTransformer: RehypeTransformer | null = null

function cachedRehypeHighlight(): RehypeTransformer {
  if (cachedHighlightTransformer === null) {
    cachedHighlightTransformer = rehypeHighlight()
  }
  return cachedHighlightTransformer
}

interface MarkdownCodeActions {
  onTriggerDiff?: (sql: string) => void
  showDiffButton?: boolean
}

const MarkdownCodeActionContext = createContext<MarkdownCodeActions>({})

function MarkdownCode({ className, children, ...rest }: ComponentPropsWithoutRef<'code'>) {
  const { onTriggerDiff, showDiffButton } = useContext(MarkdownCodeActionContext)
  const match = /language-(\w+)/.exec(className ?? '')
  const isInline = !match && !className

  if (isInline) {
    return (
      <code className={joinClassNames([INLINE_CODE_CLASSES, className])} {...rest}>
        {children}
      </code>
    )
  }

  const language = match?.[1]

  return (
    <AiCodeBlock
      language={language}
      onTriggerDiff={onTriggerDiff}
      showDiffButton={showDiffButton}
    >
      {children}
    </AiCodeBlock>
  )
}

const REMARK_PLUGINS = [remarkGfm]
const REHYPE_PLUGINS = [cachedRehypeHighlight]
const MARKDOWN_COMPONENTS: Components = {
  ...MARKDOWN_ELEMENTS,
  code: MarkdownCode,
}

const MarkdownBlock = memo(function MarkdownBlock({ content }: { content: string }) {
  return (
    <Markdown
      remarkPlugins={REMARK_PLUGINS}
      rehypePlugins={REHYPE_PLUGINS}
      components={MARKDOWN_COMPONENTS}
    >
      {content}
    </Markdown>
  )
})

export interface MarkdownRendererProps {
  content: string
  isStreaming?: boolean
  onTriggerDiff?: (sql: string) => void
  showDiffButton?: boolean
}

export const MarkdownRenderer = memo(function MarkdownRenderer({
  content,
  isStreaming = false,
  onTriggerDiff,
  showDiffButton,
}: MarkdownRendererProps) {
  const codeActions = useMemo<MarkdownCodeActions>(
    () => ({ onTriggerDiff: onTriggerDiff, showDiffButton: showDiffButton }),
    [onTriggerDiff, showDiffButton]
  )
  const blocks = useMemo(
    () => (isStreaming ? splitStreamingMarkdownBlocks(content) : [content]),
    [content, isStreaming]
  )

  return (
    <MarkdownCodeActionContext.Provider value={codeActions}>
      <div className="*:first:mt-0 *:last:mb-0" data-testid="markdown-renderer">
        {blocks.map((block, index) => (
          <MarkdownBlock key={index} content={block} />
        ))}
      </div>
    </MarkdownCodeActionContext.Provider>
  )
})
