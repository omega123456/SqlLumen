import type { ReactNode } from 'react'
import { CopyIcon } from '@phosphor-icons/react'
import { joinClassNames } from '../../lib/class-names'
import { ASSISTANT_QUIET, ASSISTANT_SQL, ASSISTANT_STRONG } from '../../lib/class-names-assistant'
import { IconButton } from '../common/IconButton'
import {
  boundValuesOf,
  copyStatement,
  statementOf,
  useHighlightedSql,
  type ReviewSource,
} from './query-review-support'

const COPY_ICON_SIZE = 14

export interface SqlTextProps {
  statement: string
  className?: string
}

export function SqlText({ statement, className }: SqlTextProps) {
  const highlighted = useHighlightedSql(statement)
  return (
    <pre className={joinClassNames([ASSISTANT_SQL, className])} data-testid="ai-review-sql">
      {highlighted}
    </pre>
  )
}

export function CopySqlButton({ statement }: { statement: string }) {
  return (
    <IconButton
      size="sm"
      title="Copy SQL"
      aria-label="Copy SQL"
      onClick={() => void copyStatement(statement)}
    >
      <CopyIcon size={COPY_ICON_SIZE} aria-hidden />
    </IconButton>
  )
}

export function BoundValues(source: ReviewSource) {
  const values = boundValuesOf(source)
  if (values.length === 0) return null
  return (
    <ol className="flex flex-col gap-0.5 font-mono text-meta" aria-label="Bound values in order">
      {values.map((bound, index) => (
        <li key={`${index}-${bound.value}`} className="flex gap-2">
          <span className={ASSISTANT_QUIET}>?{index + 1}</span>{' '}
          <span className={joinClassNames(['min-w-0 wrap-anywhere', ASSISTANT_STRONG])}>
            {bound.value}
          </span>{' '}
          <span className={ASSISTANT_QUIET}>{bound.typeName}</span>
        </li>
      ))}
    </ol>
  )
}

export interface ReadSqlProps {
  source: ReviewSource
  note?: ReactNode
  sqlClassName?: string
}

export function ReadSql({ source, note, sqlClassName }: ReadSqlProps) {
  const statement = statementOf(source)
  return (
    <div className="flex items-start gap-1">
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {note}
        <SqlText statement={statement} className={sqlClassName} />
        <BoundValues approval={source.approval} operation={source.operation} />
      </div>
      <CopySqlButton statement={statement} />
    </div>
  )
}
