import { ScrollIcon } from '@phosphor-icons/react'
import { joinClassNames } from '../../lib/class-names'
import { AI_COMPOSER_MENU_POPUP, AI_COMPOSER_QUIET_TEXT } from '../../lib/class-names-ai'
import { FOCUS_RING } from '../../lib/focus-ring'
import { SCOPE_ICONS, qualifiedScopeLabel } from '../../lib/assistant-scope-display'
import type { EffectiveSkill, InstructionEntry } from '../../lib/ai-instructions-commands'
import type { ProfileInstructions } from '../../stores/ai-instructions-store'
import { useSettingsStore } from '../../stores/settings-store'
import { Button } from '../common/Button'

const BUTTON_ICON_SIZE = 16
const ROW_ICON_SIZE = 16
const EDITS_NOTE = 'Edits apply from your next message.'
const INSTRUCTIONS_SECTION = 'ai-instructions'
const SKILLS_SECTION = 'ai-skills'

const BUTTON_STATE_CLASSES = {
  open: 'inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-control bg-light-fill-subtle-hover px-1.5 text-size-caption text-light-on-surface hover:bg-light-fill-subtle-hover dark:bg-dark-fill-subtle-hover dark:text-dark-on-surface dark:hover:bg-dark-fill-subtle-hover',
  closed:
    'inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-control px-1.5 text-size-caption text-light-on-surface-variant hover:bg-light-fill-subtle-hover dark:text-dark-on-surface-variant dark:hover:bg-dark-fill-subtle-hover',
} as const

export interface InstructionsButtonProps {
  scopeCount: number
  open: boolean
  onToggle: () => void
}

export function InstructionsButton({ scopeCount, open, onToggle }: InstructionsButtonProps) {
  if (scopeCount === 0) return null
  return (
    <Button
      variant="bare"
      aria-label="Instructions and skills in this chat"
      aria-expanded={open}
      onClick={() => onToggle()}
      data-testid="ai-instructions-button"
      className={joinClassNames([BUTTON_STATE_CLASSES[open ? 'open' : 'closed'], FOCUS_RING])}
    >
      <ScrollIcon size={BUTTON_ICON_SIZE} aria-hidden className="shrink-0" />
      <span className="tabular-nums">{scopeCount}</span>
    </Button>
  )
}

function InstructionRow({ entry }: { entry: InstructionEntry }) {
  const ScopeGlyph = SCOPE_ICONS[entry.scope]
  return (
    <div className="flex items-start gap-2.5 px-3.5 py-1.5">
      <ScopeGlyph
        size={ROW_ICON_SIZE}
        aria-hidden
        className={joinClassNames(['mt-0.5 shrink-0', AI_COMPOSER_QUIET_TEXT])}
      />
      <span className="min-w-0 flex-1">
        <span className="block text-size-caption font-semibold text-light-on-surface dark:text-dark-on-surface">
          {qualifiedScopeLabel(entry)}
        </span>
        <span
          className={joinClassNames(['line-clamp-2 text-size-caption', AI_COMPOSER_QUIET_TEXT])}
        >
          {entry.content}
        </span>
      </span>
    </div>
  )
}

function overrideNote(overridden: readonly EffectiveSkill[], winners: readonly EffectiveSkill[]) {
  const shadowed = overridden[0]
  if (!shadowed) return EDITS_NOTE
  const winner = winners.find((entry) => entry.skill.name === shadowed.skill.name)
  if (!winner) return EDITS_NOTE
  return `/${shadowed.skill.name} comes from ${winner.ownerLabel} and overrides the ${shadowed.ownerLabel} one. ${EDITS_NOTE}`
}

function closeAndOpenSettings(section: string, onClose: () => void): void {
  onClose()
  useSettingsStore.getState().openDialog(section)
}

export interface InstructionsPopoverProps {
  instructions: ProfileInstructions
  onClose: () => void
}

export function InstructionsPopover({ instructions, onClose }: InstructionsPopoverProps) {
  const { preview, skills } = instructions
  return (
    <div className={AI_COMPOSER_MENU_POPUP} data-testid="ai-instructions-popover">
      <div className="flex items-baseline justify-between px-3.5 pt-3 pb-1">
        <span className="text-size-row font-semibold text-light-on-surface dark:text-dark-on-surface">
          Instructions
        </span>
        <span
          className={joinClassNames(['text-size-caption tabular-nums', AI_COMPOSER_QUIET_TEXT])}
        >
          ≈ {preview.tokens} tokens · every message
        </span>
      </div>
      {preview.entries.map((entry) => (
        <InstructionRow key={entry.scope} entry={entry} />
      ))}
      <div className="mx-3.5 my-1.5 h-px bg-light-stroke-divider dark:bg-dark-stroke-divider" />
      <div className="flex items-baseline justify-between px-3.5 pt-1 pb-1">
        <span className="text-size-row font-semibold text-light-on-surface dark:text-dark-on-surface">
          Skills
        </span>
        <span className={joinClassNames(['text-size-caption', AI_COMPOSER_QUIET_TEXT])}>
          {skills.skills.length} available · loaded only when used
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5 px-3.5 py-1.5">
        {skills.skills.map((entry) => (
          <span
            key={entry.skill.name}
            className="inline-flex h-6 items-center rounded-pill border border-light-stroke-card px-2 text-size-caption text-light-on-surface dark:border-dark-stroke-card dark:text-dark-on-surface"
          >
            /{entry.skill.name}
          </span>
        ))}
      </div>
      <p className={joinClassNames(['px-3.5 pb-2 text-size-caption', AI_COMPOSER_QUIET_TEXT])}>
        {overrideNote(skills.overridden, skills.skills)}
      </p>
      <div className="flex items-center justify-end gap-2 border-t border-light-stroke-divider px-3 py-2 dark:border-dark-stroke-divider">
        <Button
          variant="subtle"
          onClick={() => closeAndOpenSettings(INSTRUCTIONS_SECTION, onClose)}
        >
          Edit instructions
        </Button>
        <Button variant="subtle" onClick={() => closeAndOpenSettings(SKILLS_SECTION, onClose)}>
          Manage skills
        </Button>
      </div>
    </div>
  )
}
