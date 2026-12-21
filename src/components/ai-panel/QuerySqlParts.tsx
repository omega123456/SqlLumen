import { Copy } from '@phosphor-icons/react'
import { Button } from '../common/Button'
import { boundValuesOf, copyStatement, type ReviewSource } from './query-review-support'

export function BoundValues(source: ReviewSource) {
  const values = boundValuesOf(source)
  if (values.length === 0) return null
  return (
    <ol
      className="flex flex-col gap-0.5 border-t border-light-stroke-control-bottom px-3 py-2 font-mono text-meta dark:border-dark-stroke-control-bottom"
      aria-label="Bound values in order"
    >
      {values.map((bound, index) => (
        <li key={`${index}-${bound.value}`} className="wrap-anywhere">
          <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {index + 1}. {bound.typeName}
          </span>{' '}
          {bound.value}
        </li>
      ))}
    </ol>
  )
}

export function CopySqlButton({ statement }: { statement: string }) {
  return (
    <Button variant="subtleMuted" size="xs" onClick={() => void copyStatement(statement)}>
      <Copy size={14} aria-hidden />
      Copy SQL
    </Button>
  )
}
