import type { PaletteTypeFilter } from '../../types/schema'
import type { CommandPaletteFilterPillValue } from './palette-types'
import { matchSlashItems } from '../../lib/slash-match'

interface SlashKeywordOption {
  value: PaletteTypeFilter
  label: string
  alias: string
  aliases: string[]
}

const KEYWORD_OPTIONS: SlashKeywordOption[] = [
  { value: 'table', label: 'Tables', alias: '/table', aliases: ['table'] },
  { value: 'view', label: 'Views', alias: '/view', aliases: ['view'] },
  {
    value: 'procedure',
    label: 'Stored Procedures',
    alias: '/sproc',
    aliases: ['sproc', 'procedure', 'proc'],
  },
  { value: 'function', label: 'Functions', alias: '/func', aliases: ['func', 'function'] },
  { value: 'trigger', label: 'Triggers', alias: '/trigger', aliases: ['trigger'] },
]

export const TYPE_FILTER_OPTIONS: CommandPaletteFilterPillValue[] = KEYWORD_OPTIONS.map(
  (option) => ({ kind: 'object-type', value: option.value, label: option.label })
)

export const TYPE_ALIASES: ReadonlyMap<string, CommandPaletteFilterPillValue> = new Map(
  KEYWORD_OPTIONS.flatMap((option, index) =>
    option.aliases.map((alias) => [alias, TYPE_FILTER_OPTIONS[index]] as const)
  )
)

export interface SlashOption {
  id: string
  pill: CommandPaletteFilterPillValue
  meta: string
  kind: 'keyword' | 'database'
}

const ALIAS_SEPARATOR = ' '
const NO_DESCRIPTION = ''

interface MatchableKeyword {
  name: string
  description: string
  option: SlashKeywordOption
}

interface MatchableDatabase {
  name: string
  description: string
}

function keywordMatchables(): MatchableKeyword[] {
  return KEYWORD_OPTIONS.map((option) => ({
    name: option.aliases.join(ALIAS_SEPARATOR),
    description: option.label,
    option: option,
  }))
}

function keywordSlashOption(option: SlashKeywordOption): SlashOption {
  return {
    id: `keyword-${option.value}`,
    pill: { kind: 'object-type', value: option.value, label: option.label },
    meta: option.alias,
    kind: 'keyword',
  }
}

function databaseSlashOption(database: string): SlashOption {
  return {
    id: `database-${database}`,
    pill: { kind: 'database', value: database, label: database },
    meta: '/db',
    kind: 'database',
  }
}

export function buildSlashOptions(
  slashQuery: string,
  databases: ReadonlyArray<string>
): SlashOption[] {
  const keywordOptions = matchSlashItems(keywordMatchables(), slashQuery).map((match) =>
    keywordSlashOption(match.item.option)
  )
  const databaseItems: MatchableDatabase[] = databases.map((database) => ({
    name: database,
    description: NO_DESCRIPTION,
  }))
  const databaseOptions = matchSlashItems(databaseItems, slashQuery).map((match) =>
    databaseSlashOption(match.item.name)
  )
  return [...keywordOptions, ...databaseOptions]
}
