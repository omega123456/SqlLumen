import { memo, useState } from 'react'
import { BookOpenTextIcon, CaretDownIcon, CaretRightIcon } from '@phosphor-icons/react'
import { joinClassNames } from '../../lib/class-names'
import {
  ACTIVITY_ROW_INDENT,
  ASSISTANT_ACCENT_ICON,
  ASSISTANT_META,
} from '../../lib/class-names-assistant'
import { FOCUS_RING } from '../../lib/focus-ring'
import { SCOPE_ICONS } from '../../lib/assistant-scope-display'
import { Button } from '../common/Button'
import type { SkillRun, SkillRunner } from './chat-timeline'

const ROW_ICON_SIZE = 14
const SMALL_ICON_SIZE = 12

const LEADS: Record<SkillRunner, string> = {
  you: 'Ran skill',
  assistant: 'Assistant chose skill',
}

function SkillScope({ run }: { run: SkillRun }) {
  if (!run.scope) return null
  const ScopeGlyph = SCOPE_ICONS[run.scope.scope]
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      <ScopeGlyph size={SMALL_ICON_SIZE} aria-hidden className="shrink-0" />
      {run.scope.ownerLabel}
    </span>
  )
}

export const SkillEvidence = memo(function SkillEvidence({ run }: { run: SkillRun }) {
  const [open, setOpen] = useState(run.by === 'you')
  const Caret = open ? CaretDownIcon : CaretRightIcon
  return (
    <div className="flex flex-col gap-1.5" data-testid="ai-skill-run" data-by={run.by}>
      <div className={ASSISTANT_META}>
        <BookOpenTextIcon size={ROW_ICON_SIZE} className={ASSISTANT_ACCENT_ICON} aria-hidden />
        <span className="min-w-0">
          {LEADS[run.by]}{' '}
          <span className="font-semibold whitespace-nowrap text-light-on-surface dark:text-dark-on-surface">
            /{run.name}
          </span>
        </span>
        <SkillScope run={run} />
        <Button
          variant="bare"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          data-testid="ai-skill-run-toggle"
          className={joinClassNames([
            'ml-auto inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-control px-1 py-0.5 text-meta font-semibold text-light-primary hover:bg-light-fill-subtle-hover dark:text-dark-primary dark:hover:bg-dark-fill-subtle-hover',
            FOCUS_RING,
          ])}
        >
          <Caret size={SMALL_ICON_SIZE} aria-hidden />
          Instructions
        </Button>
      </div>
      {open && (
        <p
          data-testid="ai-skill-run-body"
          className={joinClassNames([
            'rounded-card bg-light-surface-container-lowest px-3 py-2 text-meta whitespace-pre-wrap text-light-on-surface-variant dark:bg-dark-surface-container-lowest dark:text-dark-on-surface-variant',
            ACTIVITY_ROW_INDENT,
          ])}
        >
          {run.body}
        </p>
      )}
    </div>
  )
})

export interface UserSkillBubbleProps {
  name: string
  text: string
}

export function UserSkillBubble({ name, text }: UserSkillBubbleProps) {
  return (
    <div
      className="flex max-w-17/20 flex-col items-end gap-1 self-end"
      data-testid="ai-user-skill-bubble"
    >
      <div className="rounded-t-overlay rounded-bl-overlay rounded-br-track bg-light-fill-accent-tint px-3 py-2 text-body text-light-on-surface dark:bg-dark-fill-accent-tint dark:text-dark-on-surface">
        <span className="mr-1.5 inline-flex h-6 items-center gap-1 rounded-pill bg-light-primary-a12 px-2 align-middle text-size-caption font-semibold text-light-primary dark:bg-dark-primary-a12 dark:text-dark-primary">
          <BookOpenTextIcon size={SMALL_ICON_SIZE} aria-hidden />/{name}
        </span>
        {text}
      </div>
    </div>
  )
}
