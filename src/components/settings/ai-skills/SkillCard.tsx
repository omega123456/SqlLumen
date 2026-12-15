import { BookOpenTextIcon, PlusIcon, WarningIcon } from '@phosphor-icons/react'
import { joinClassNames } from '../../../lib/class-names'
import type { AiSkill, SkillInvocationMode } from '../../../lib/ai-instructions-commands'
import { Button } from '../../common/Button'
import { SCOPE_CARD, SCOPE_CARD_DIVIDER, ScopeCardHeader } from '../ScopeCardHeader'
import type { ScopeTarget } from '../ai-instructions/scope-targets'
import { SkillActionsMenu } from './SkillActionsMenu'

const ROW_ICON_SIZE = 16
const CAPTION_ICON_SIZE = 12
const MUTED = 'text-light-on-surface-variant dark:text-dark-on-surface-variant'

const INVOCATION_LABELS: Record<SkillInvocationMode, string> = {
  both: 'You or the assistant',
  user: 'Only you',
  model: 'Only the assistant',
}

const NAME_TONES = {
  overridden:
    'shrink-0 text-body font-semibold text-light-text-disabled line-through dark:text-dark-text-disabled',
  active: 'shrink-0 text-body font-semibold text-light-on-surface dark:text-dark-on-surface',
} as const

export interface SkillRowData {
  skill: AiSkill
  overriddenBy: string | null
}

interface SkillRowProps {
  row: SkillRowData
  connectionName: string
  onEdit: (skill: AiSkill) => void
  onDelete: (skill: AiSkill) => void
}

function SkillRow({ row, connectionName, onEdit, onDelete }: SkillRowProps) {
  const { skill, overriddenBy } = row
  const isOverridden = overriddenBy !== null
  return (
    <div
      className={joinClassNames(['flex items-center gap-3 py-2.5 pr-3 pl-4', SCOPE_CARD_DIVIDER])}
      data-testid={`ai-skill-row-${skill.scope}-${skill.name}`}
      data-overridden={isOverridden}
    >
      <span
        className={joinClassNames([
          'flex size-8 shrink-0 items-center justify-center rounded-control bg-light-surface-container dark:bg-dark-surface-container',
          MUTED,
        ])}
      >
        <BookOpenTextIcon size={ROW_ICON_SIZE} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className={NAME_TONES[isOverridden ? 'overridden' : 'active']}>/{skill.name}</span>
          <span
            className={joinClassNames([
              'inline-flex h-5 shrink-0 items-center rounded-pill border border-light-stroke-card px-2 text-size-caption dark:border-dark-stroke-card',
              MUTED,
            ])}
          >
            {INVOCATION_LABELS[skill.invocation]}
          </span>
        </span>
        {isOverridden && (
          <span className={joinClassNames(['flex items-center gap-1 text-caption', MUTED])}>
            <WarningIcon size={CAPTION_ICON_SIZE} aria-hidden className="shrink-0" />
            Overridden for {connectionName} by {overriddenBy}
          </span>
        )}
        {!isOverridden && (
          <span className={joinClassNames(['block truncate text-caption', MUTED])}>
            {skill.description}
          </span>
        )}
      </span>
      <Button variant="subtle" onClick={() => onEdit(skill)}>
        Edit
      </Button>
      <SkillActionsMenu skillName={skill.name} onDelete={() => onDelete(skill)} />
    </div>
  )
}

export interface SkillCardProps {
  target: ScopeTarget
  rows: SkillRowData[]
  connectionName: string
  onAdd: (target: ScopeTarget) => void
  onEdit: (skill: AiSkill) => void
  onDelete: (skill: AiSkill) => void
}

export function SkillCard(props: SkillCardProps) {
  const { target, rows } = props
  const count = rows.length === 1 ? '1 skill' : `${rows.length} skills`
  return (
    <div className={SCOPE_CARD} data-testid={`ai-skills-${target.scope}`}>
      <ScopeCardHeader
        heading={target.heading}
        aside={<span className={joinClassNames(['text-caption', MUTED])}>{count}</span>}
      />
      {rows.map((row) => (
        <SkillRow
          key={row.skill.id}
          row={row}
          connectionName={props.connectionName}
          onEdit={props.onEdit}
          onDelete={props.onDelete}
        />
      ))}
      <div className={joinClassNames(['py-2 pr-4 pl-11', SCOPE_CARD_DIVIDER])}>
        <Button
          variant="subtle"
          onClick={() => props.onAdd(target)}
          data-testid={`ai-skill-add-${target.scope}`}
        >
          <PlusIcon size={ROW_ICON_SIZE} aria-hidden /> Add skill
        </Button>
      </div>
    </div>
  )
}
