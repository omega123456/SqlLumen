import type { KeyboardEvent } from 'react'
import { joinClassNames } from '../../../lib/class-names'
import {
  INSTRUCTIONS_CHARACTER_LIMIT,
  INSTRUCTIONS_WARNING_CHARACTERS,
} from '../../../lib/ai-instructions-commands'
import { Button } from '../../common/Button'
import { Textarea } from '../../common/Textarea'
import { SCOPE_CARD, SCOPE_CARD_DIVIDER, ScopeCardHeader } from '../ScopeCardHeader'
import { formatCharacterCount, type ScopeTarget } from './scope-targets'

const TEXTAREA_ROWS = 3
const MUTED = 'text-light-on-surface-variant dark:text-dark-on-surface-variant'

type CounterTone = 'quiet' | 'warning' | 'error'

const COUNTER_TONES: Record<CounterTone, string> = {
  quiet: MUTED,
  warning: 'text-light-warning dark:text-dark-warning',
  error: 'text-light-error dark:text-dark-error',
}

function counterTone(count: number): CounterTone {
  if (count > INSTRUCTIONS_CHARACTER_LIMIT) return 'error'
  if (count >= INSTRUCTIONS_WARNING_CHARACTERS) return 'warning'
  return 'quiet'
}

const STATUS_TONES = {
  dirty: 'text-caption text-light-primary dark:text-dark-primary',
  saved: 'text-caption text-light-on-surface-variant dark:text-dark-on-surface-variant',
} as const

export interface InstructionCardProps {
  target: ScopeTarget
  value: string
  dirty: boolean
  onChange: (text: string) => void
  onSave: () => void
  onRevert: () => void
}

export function InstructionCard(props: InstructionCardProps) {
  const { target, value, dirty } = props
  const count = value.length
  const tone = counterTone(count)
  const tooLong = tone === 'error'
  const canSave = dirty && !tooLong
  const revertOnEscape = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Escape') return
    if (!dirty) return
    event.preventDefault()
    event.stopPropagation()
    props.onRevert()
  }
  return (
    <div className={SCOPE_CARD} data-testid={`ai-instructions-${target.scope}`}>
      <ScopeCardHeader
        heading={target.heading}
        aside={
          <span className={STATUS_TONES[dirty ? 'dirty' : 'saved']}>
            {dirty ? 'Unsaved changes' : 'Saved'}
          </span>
        }
      />
      <div className={joinClassNames(['px-4 pt-3 pb-3', SCOPE_CARD_DIVIDER])}>
        <Textarea
          rows={TEXTAREA_ROWS}
          value={value}
          aria-label={`Instructions for ${target.qualifiedLabel}`}
          data-testid={`ai-instructions-text-${target.scope}`}
          onChange={(event) => props.onChange(event.target.value)}
          onKeyDown={revertOnEscape}
        />
        <div className="mt-2 flex items-center gap-2">
          <span
            className={joinClassNames(['flex-1 text-caption tabular-nums', COUNTER_TONES[tone]])}
            data-tone={tone}
          >
            {formatCharacterCount(count, INSTRUCTIONS_CHARACTER_LIMIT)}
          </span>
          {dirty && (
            <Button variant="subtle" onClick={props.onRevert}>
              Revert
            </Button>
          )}
          <Button
            variant={dirty ? 'accent' : 'default'}
            disabled={!canSave}
            onClick={props.onSave}
            data-testid={`ai-instructions-save-${target.scope}`}
          >
            Save
          </Button>
        </div>
      </div>
    </div>
  )
}
