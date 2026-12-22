import { XIcon } from '@phosphor-icons/react'
import { joinClassNames } from '../../../lib/class-names'
import { AI_COMPOSER_QUIET_TEXT, AI_SKILL_PILL } from '../../../lib/class-names-ai'
import { FOCUS_RING } from '../../../lib/focus-ring'
import { SCOPE_ICONS } from '../../../lib/assistant-scope-display'
import type { ComposerCommand } from '../../../stores/ai-store/sessions'
import { Button } from '../../common/Button'
import { SlashItemGlyph } from '../SlashCommandDropdown'

const ITEM_ICON_SIZE = 14
const REMOVE_ICON_SIZE = 12
const SCOPE_ICON_SIZE = 12

export interface ComposerCommandChipProps {
  command: ComposerCommand
  onRemove: () => void
}

export function ComposerCommandChip({ command, onRemove }: ComposerCommandChipProps) {
  const ScopeGlyph = SCOPE_ICONS[command.scope]
  return (
    <div
      className="mx-4 mt-2.5 flex min-w-0 items-center gap-2"
      data-testid="ai-command-chip"
      data-kind={command.kind}
    >
      <span className={AI_SKILL_PILL}>
        <SlashItemGlyph item={command} size={ITEM_ICON_SIZE} />/{command.name}
        <Button
          variant="bare"
          aria-label={`Remove /${command.name}`}
          onClick={onRemove}
          data-testid="ai-command-chip-remove"
          className={joinClassNames([
            'inline-flex size-5 cursor-pointer items-center justify-center rounded-round hover:bg-light-primary-a20 dark:hover:bg-dark-primary-a20',
            FOCUS_RING,
          ])}
        >
          <XIcon size={REMOVE_ICON_SIZE} aria-hidden />
        </Button>
      </span>
      <span
        className={joinClassNames([
          'flex min-w-0 items-center gap-1 text-size-caption',
          AI_COMPOSER_QUIET_TEXT,
        ])}
      >
        <ScopeGlyph size={SCOPE_ICON_SIZE} aria-hidden className="shrink-0" />
        <span className="shrink-0">{command.scopeLabel}</span>
        <span aria-hidden>·</span>
        <span className="truncate">{command.description}</span>
      </span>
    </div>
  )
}
