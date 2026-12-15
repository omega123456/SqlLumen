import { MagnifyingGlassIcon, SlidersHorizontalIcon } from '@phosphor-icons/react'
import { joinClassNames, SCROLLBAR } from '../../lib/class-names'
import {
  AI_COMPOSER_KEYCAP,
  AI_COMPOSER_MENU_POPUP,
  AI_COMPOSER_QUIET_TEXT,
  AI_SLASH_ICON_TILE_STATE,
} from '../../lib/class-names-ai'
import { FOCUS_RING } from '../../lib/focus-ring'
import { SCOPE_ICONS } from '../../lib/assistant-scope-display'
import type { SlashMenuItem } from '../../lib/slash-commands'
import { COMMAND_ICONS, SKILL_ICON, SLASH_LISTBOX_ID, slashOptionId } from './slash-menu-model'
import type { SlashMatch } from '../../lib/slash-match'
import { Button } from '../common/Button'

const ROW_ICON_SIZE = 16
const SCOPE_ICON_SIZE = 12
const FOOTER_ICON_SIZE = 14
const COMMANDS_HEADING = 'Commands'

export function SlashItemGlyph({ item, size }: { item: SlashMenuItem; size: number }) {
  const Glyph = COMMAND_ICONS[item.name] ?? SKILL_ICON
  return <Glyph size={size} aria-hidden />
}

const ROW_STATE_CLASSES = {
  active:
    'mx-1.5 flex cursor-pointer items-center gap-3 rounded-control bg-light-fill-subtle-hover px-2 py-1.5 dark:bg-dark-fill-subtle-hover',
  idle: 'mx-1.5 flex cursor-pointer items-center gap-3 rounded-control px-2 py-1.5 hover:bg-light-fill-subtle-hover dark:hover:bg-dark-fill-subtle-hover',
} as const

function rowState(active: boolean): keyof typeof ROW_STATE_CLASSES {
  return active ? 'active' : 'idle'
}

function HighlightedName({ match }: { match: SlashMatch<SlashMenuItem> }) {
  const { name } = match.item
  const range = match.nameRange
  if (!range) return <>{name}</>
  const end = range.start + range.length
  return (
    <>
      {name.slice(0, range.start)}
      <span className="text-light-primary underline decoration-1 underline-offset-2 dark:text-dark-primary">
        {name.slice(range.start, end)}
      </span>
      {name.slice(end)}
    </>
  )
}

function ScopeTag({ item }: { item: SlashMenuItem }) {
  const ScopeGlyph = SCOPE_ICONS[item.scope]
  return (
    <span
      className={joinClassNames([
        'flex shrink-0 items-center gap-1 self-start pt-0.5 text-size-caption',
        AI_COMPOSER_QUIET_TEXT,
      ])}
    >
      <ScopeGlyph size={SCOPE_ICON_SIZE} aria-hidden />
      {item.scopeLabel}
    </span>
  )
}

interface RowProps {
  match: SlashMatch<SlashMenuItem>
  active: boolean
  onPick: (item: SlashMenuItem) => void
  onHover: () => void
}

function Row({ match, active, onPick, onHover }: RowProps) {
  const { item } = match
  const state = rowState(active)
  return (
    <div
      role="option"
      id={slashOptionId(item)}
      aria-selected={active}
      data-active={active}
      data-testid={`slash-command-item-${item.name}`}
      onMouseDown={(event) => event.preventDefault()}
      onMouseEnter={onHover}
      onClick={() => onPick(item)}
      className={ROW_STATE_CLASSES[state]}
    >
      <span className={AI_SLASH_ICON_TILE_STATE[state]}>
        <SlashItemGlyph item={item} size={ROW_ICON_SIZE} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="shrink-0 text-size-row font-semibold text-light-on-surface dark:text-dark-on-surface">
            /<HighlightedName match={match} />
          </span>
          {active && (
            <span className="truncate text-size-caption text-light-outline dark:text-dark-outline">
              {item.argumentHint}
            </span>
          )}
        </span>
        <span
          className={joinClassNames(['block truncate text-size-caption', AI_COMPOSER_QUIET_TEXT])}
        >
          {item.description}
        </span>
      </span>
      <ScopeTag item={item} />
    </div>
  )
}

function SectionHeading({ label }: { label: string }) {
  return (
    <div
      role="presentation"
      className={joinClassNames([
        'px-3.5 pt-2.5 pb-1 text-size-caption font-semibold',
        AI_COMPOSER_QUIET_TEXT,
      ])}
    >
      {label}
    </div>
  )
}

function Footer({ onManageSkills }: { onManageSkills: () => void }) {
  return (
    <div
      className={joinClassNames([
        'flex h-9 shrink-0 items-center gap-3 border-t border-light-stroke-divider px-3.5 text-size-caption dark:border-dark-stroke-divider',
        AI_COMPOSER_QUIET_TEXT,
      ])}
    >
      <span className="flex items-center gap-1">
        <kbd className={AI_COMPOSER_KEYCAP}>↑</kbd>
        <kbd className={AI_COMPOSER_KEYCAP}>↓</kbd>
        Move
      </span>
      <span className="flex items-center gap-1">
        <kbd className={AI_COMPOSER_KEYCAP}>↵</kbd>
        Choose
      </span>
      <span className="flex items-center gap-1">
        <kbd className={AI_COMPOSER_KEYCAP}>Esc</kbd>
        Close
      </span>
      <span className="flex-1" />
      <Button
        variant="bare"
        onMouseDown={(event) => event.preventDefault()}
        onClick={onManageSkills}
        data-testid="slash-manage-skills"
        className={joinClassNames([
          'flex cursor-pointer items-center gap-1 rounded-control text-light-primary dark:text-dark-primary',
          FOCUS_RING,
        ])}
      >
        <SlidersHorizontalIcon size={FOOTER_ICON_SIZE} aria-hidden />
        Manage skills
      </Button>
    </div>
  )
}

function NoMatch({ query }: { query: string }) {
  return (
    <div
      className="mx-1.5 flex items-center gap-3 px-2 py-2.5"
      role="status"
      aria-live="polite"
      data-testid="slash-no-match"
    >
      <span
        className={joinClassNames([
          'flex size-8 shrink-0 items-center justify-center rounded-control bg-light-surface-container dark:bg-dark-surface-container',
          AI_COMPOSER_QUIET_TEXT,
        ])}
      >
        <MagnifyingGlassIcon size={ROW_ICON_SIZE} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-size-row text-light-on-surface dark:text-dark-on-surface">
          No command or skill matches <span className="font-semibold">/{query}</span>
        </span>
        <span className={joinClassNames(['block text-size-caption', AI_COMPOSER_QUIET_TEXT])}>
          Press Enter to send it as a message.
        </span>
      </span>
    </div>
  )
}

export interface SlashCommandDropdownProps {
  query: string
  matches: SlashMatch<SlashMenuItem>[]
  highlightedIndex: number
  connectionLabel: string
  onSelect: (item: SlashMenuItem) => void
  onHighlightChange: (index: number) => void
  onManageSkills: () => void
}

interface MenuSectionProps {
  label: string
  matches: SlashMatch<SlashMenuItem>[]
  menu: SlashCommandDropdownProps
}

function MenuSection({ label, matches, menu }: MenuSectionProps) {
  if (matches.length === 0) return null
  return (
    <div role="group" aria-label={label}>
      <SectionHeading label={label} />
      {matches.map((match) => {
        const index = menu.matches.indexOf(match)
        return (
          <Row
            key={match.item.name}
            match={match}
            active={index === menu.highlightedIndex}
            onPick={menu.onSelect}
            onHover={() => menu.onHighlightChange(index)}
          />
        )
      })}
    </div>
  )
}

export function SlashCommandDropdown(props: SlashCommandDropdownProps) {
  const commands = props.matches.filter((match) => match.item.kind === 'command')
  const skills = props.matches.filter((match) => match.item.kind === 'skill')
  return (
    <div className={AI_COMPOSER_MENU_POPUP} data-testid="slash-command-dropdown">
      <div
        role="listbox"
        id={SLASH_LISTBOX_ID}
        aria-label="Commands and skills"
        className={joinClassNames(['max-h-100 overflow-y-auto pb-1.5', SCROLLBAR])}
      >
        {props.matches.length === 0 && <NoMatch query={props.query} />}
        <MenuSection label={COMMANDS_HEADING} matches={commands} menu={props} />
        <MenuSection label={`Skills for ${props.connectionLabel}`} matches={skills} menu={props} />
      </div>
      <Footer onManageSkills={props.onManageSkills} />
    </div>
  )
}
