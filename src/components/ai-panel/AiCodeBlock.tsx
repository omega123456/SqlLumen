import { useState, useCallback, useMemo, type ReactNode } from 'react'
import { Copy, GitDiff } from '@phosphor-icons/react'
import { Button } from '../common/Button'
import { splitStatements } from '../query-editor/sql-parser-utils'
import { logFrontendError } from '../../lib/app-log-commands'
import { joinClassNames, SCROLLBAR } from '../../lib/class-names'

const COPIED_FEEDBACK_DURATION_MS = 2000

interface ElementWithChildren {
  props: { children?: ReactNode }
}

function isElementWithChildren(node: ReactNode): node is ReactNode & ElementWithChildren {
  return typeof node === 'object' && node !== null && 'props' in node
}

function codeLanguageClassName(language: string | undefined): string | undefined {
  return language ? `language-${language}` : undefined
}

interface CopyCodeButtonProps {
  copied: boolean
  onCopy: () => void
}

function CopyCodeButton({ copied, onCopy }: CopyCodeButtonProps) {
  const copiedLabel = 'Copied!'
  return (
    <Button
      variant="subtleMuted"
      size="sm"
      onClick={onCopy}
      title={copied ? copiedLabel : 'Copy code'}
      aria-label={copied ? copiedLabel : 'Copy SQL'}
      data-testid="ai-code-copy-button"
    >
      <Copy size={16} />
      {copied ? copiedLabel : 'Copy'}
    </Button>
  )
}

export interface AiCodeBlockProps {
  language?: string
  children: ReactNode
  onTriggerDiff?: (sql: string) => void
  showDiffButton?: boolean
}

function extractText(node: ReactNode): string {
  if (typeof node === 'string') return node
  if (typeof node === 'number') return String(node)
  if (!node) return ''
  if (Array.isArray(node)) return node.map(extractText).join('')
  if (isElementWithChildren(node)) {
    return extractText(node.props.children)
  }
  return ''
}

function DiffButton({ onDiff }: { onDiff: () => void }) {
  return (
    <Button
      variant="subtleMuted"
      size="sm"
      onClick={onDiff}
      title="View diff"
      aria-label="View diff"
      data-testid="ai-code-diff-button"
    >
      <GitDiff size={16} />
      Diff
    </Button>
  )
}

interface CodeBlockBodyProps {
  language: string | undefined
  children: ReactNode
}

function CodeBlockBody({ language, children }: CodeBlockBodyProps) {
  return (
    <pre
      className={joinClassNames([
        'overflow-x-auto px-3 py-2.5 font-mono text-size-code-block leading-4.75 whitespace-pre-wrap text-light-token-text dark:text-dark-token-text',
        SCROLLBAR,
      ])}
    >
      <code className={joinClassNames(['font-mono', codeLanguageClassName(language)])}>
        {children}
      </code>
    </pre>
  )
}

export function AiCodeBlock({
  language,
  children,
  onTriggerDiff,
  showDiffButton = false,
}: AiCodeBlockProps) {
  const [copied, setCopied] = useState(false)

  const getTextContent = useCallback((): string => extractText(children), [children])

  const isSql = language === 'sql' || language === 'mysql'

  const isSingleStatement = useMemo((): boolean => {
    if (!isSql) return false
    const text = getTextContent()
    if (!text.trim()) return false
    return splitStatements(text).length === 1
  }, [isSql, getTextContent])

  const handleCopy = useCallback(async () => {
    try {
      const text = getTextContent()
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), COPIED_FEEDBACK_DURATION_MS)
    } catch (error) {
      logFrontendError('[ai-panel] Failed to copy code:', error)
    }
  }, [getTextContent])

  const handleDiff = useCallback(() => {
    if (!onTriggerDiff) return
    onTriggerDiff(getTextContent())
  }, [onTriggerDiff, getTextContent])

  const canShowDiff = Boolean(showDiffButton && isSql && isSingleStatement && onTriggerDiff)

  return (
    <div className="font-body whitespace-normal" data-testid="ai-code-block">
      <div className="overflow-hidden rounded-card bg-light-surface-container-lowest dark:bg-dark-surface-container-lowest">
        <CodeBlockBody language={language}>{children}</CodeBlockBody>
      </div>
      <div className="mt-1 -ml-2 flex gap-0.5">
        <CopyCodeButton copied={copied} onCopy={handleCopy} />
        {canShowDiff && <DiffButton onDiff={handleDiff} />}
      </div>
    </div>
  )
}
