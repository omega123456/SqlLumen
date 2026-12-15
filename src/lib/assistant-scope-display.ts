import {
  BookmarkSimpleIcon,
  DatabaseIcon,
  FolderOpenIcon,
  GlobeIcon,
  type Icon,
} from '@phosphor-icons/react'
import type { AssistantScope, ScopeLabel } from '../types/assistant'
import type { SlashItemScope } from './slash-commands'

export const SCOPE_ICONS: Record<SlashItemScope, Icon> = {
  builtin: BookmarkSimpleIcon,
  connection: DatabaseIcon,
  group: FolderOpenIcon,
  global: GlobeIcon,
}

const SCOPE_PREFIXES: Record<AssistantScope, string> = {
  global: '',
  group: 'Group: ',
  connection: 'Connection: ',
}

export function qualifiedScopeLabel(label: ScopeLabel): string {
  return `${SCOPE_PREFIXES[label.scope]}${label.ownerLabel}`
}

const ASSISTANT_SCOPES: ReadonlySet<unknown> = new Set<AssistantScope>([
  'global',
  'group',
  'connection',
])

export function isAssistantScope(value: unknown): value is AssistantScope {
  return ASSISTANT_SCOPES.has(value)
}
