import { useId, useState, type ReactNode } from 'react'
import { CaretDown, CaretRight, type Icon } from '@phosphor-icons/react'
import { joinClassNames } from '../../lib/class-names'
import { FOCUS_RING } from '../../lib/focus-ring'
import { Button } from '../common/Button'

interface SettingsExpanderProps {
  icon: Icon
  title: string
  description?: string
  summary: string
  action?: ReactNode
  children: ReactNode
  defaultOpen?: boolean
  invalid?: boolean
  testId?: string
}

function ExpanderLabel({ title, caption }: { title: string; caption?: string }) {
  return (
    <span className="min-w-0 flex-1 wrap-anywhere">
      {title}
      {caption && (
        <span className="block text-caption text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {caption}
        </span>
      )}
    </span>
  )
}

export function SettingsExpander({
  icon: RowIcon,
  title,
  description,
  summary,
  action,
  children,
  defaultOpen = false,
  invalid = false,
  testId,
}: SettingsExpanderProps) {
  const panelId = useId()
  const [expanded, setExpanded] = useState(defaultOpen)
  const open = expanded || invalid
  const Caret = open ? CaretDown : CaretRight
  const caption = action ? summary : description
  return (
    <div
      data-testid={testId}
      className="rounded-card border border-light-stroke-card bg-light-surface-container-high dark:border-dark-stroke-card dark:bg-dark-surface-container-high"
    >
      <div className="relative flex min-h-17 items-center gap-4 px-4 max-medium:flex-wrap max-medium:gap-1 max-medium:py-2">
        <Button
          variant="bare"
          className={joinClassNames([
            'flex min-w-0 flex-1 cursor-default items-center gap-4 py-3 text-left text-body after:absolute after:inset-0 after:rounded-card hover:after:bg-light-fill-subtle-hover dark:hover:after:bg-dark-fill-subtle-hover',
            FOCUS_RING,
          ])}
          aria-label={title}
          aria-expanded={open}
          aria-controls={panelId}
          aria-disabled={invalid}
          onClick={() => setExpanded(!open)}
        >
          <RowIcon size={20} className="shrink-0" aria-hidden />
          <ExpanderLabel title={title} caption={caption} />
          {!action && (
            <span
              className="max-w-1/2 truncate text-caption text-light-on-surface-variant dark:text-dark-on-surface-variant"
              title={summary}
            >
              {summary}
            </span>
          )}
        </Button>
        {action && (
          <div className="relative max-w-full max-medium:order-last max-medium:w-full">
            {action}
          </div>
        )}
        <Caret size={14} className="pointer-events-none shrink-0" aria-hidden />
      </div>
      <div id={panelId} hidden={!open}>
        {open && children}
      </div>
    </div>
  )
}
