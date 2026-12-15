import { BookOpenTextIcon, type Icon } from '@phosphor-icons/react'
import { SLASH_COMMANDS, type SlashMenuItem } from '../../lib/slash-commands'

export const SLASH_LISTBOX_ID = 'slash-command-listbox'

export const SKILL_ICON: Icon = BookOpenTextIcon

export const COMMAND_ICONS: Record<string, Icon> = Object.fromEntries(
  SLASH_COMMANDS.map((command) => [command.name, command.icon])
)

export function slashOptionId(item: SlashMenuItem): string {
  return `slash-cmd-${item.name}`
}
