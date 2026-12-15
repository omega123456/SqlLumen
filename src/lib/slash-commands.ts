import { BookmarkSimpleIcon, type Icon } from '@phosphor-icons/react'
import { saveMemory } from './ai-memory-commands'
import type { AiMemory, MemoryScope } from './ai-memory-commands'
import { showSuccessToast, showErrorToast } from '../stores/toast-store'
import { useSettingsStore } from '../stores/settings-store'

import { logFrontend } from './app-log-commands'
import { toErrorMessage } from './error-message'
import type { EffectiveSkill } from './ai-instructions-commands'
import type { AssistantScope } from '../types/assistant'

export interface SlashCommand {
  name: string
  description: string
  argumentHint: string
  icon: Icon
  execute: (args: string, sessionId: string) => Promise<void>
}

export type SlashItemKind = 'command' | 'skill'

export type SlashItemScope = AssistantScope | 'builtin'

export interface SlashMenuItem {
  kind: SlashItemKind
  name: string
  description: string
  argumentHint: string
  scope: SlashItemScope
  scopeLabel: string
}

const BUILT_IN_SCOPE_LABEL = 'Built-in'

export type RememberScopeSetting = MemoryScope | 'ask'

export type RememberResult = { type: 'saved'; memory: AiMemory } | { type: 'ask'; content: string }

const REMEMBER_SCOPE_SETTINGS: ReadonlySet<string> = new Set<RememberScopeSetting>([
  'connection',
  'group',
  'global',
  'ask',
])

export function resolveRememberScope(): RememberScopeSetting {
  const value = useSettingsStore.getState().getSetting('ai.rememberScope')
  if (isRememberScopeSetting(value)) {
    return value
  }
  return 'connection'
}

function isRememberScopeSetting(value: string): value is RememberScopeSetting {
  return REMEMBER_SCOPE_SETTINGS.has(value)
}

export async function executeRemember(
  args: string,
  sessionId: string,
  scope?: MemoryScope
): Promise<RememberResult> {
  const trimmed = args.trim()
  if (!trimmed) {
    showErrorToast('Please provide text to remember')
    throw new Error('Cannot save empty memory. Usage: /remember <text>')
  }

  const resolved: RememberScopeSetting = scope ?? resolveRememberScope()

  if (resolved === 'ask') {
    return { type: 'ask', content: trimmed }
  }

  try {
    const memory = await saveMemory({ sessionId: sessionId, content: trimmed, scope: resolved })
    showSuccessToast('Memory saved')
    return { type: 'saved', memory: memory }
  } catch (error) {
    const message = toErrorMessage(error)
    logFrontend('error', `[slash-commands] /remember failed: ${message}`)
    showErrorToast('Failed to save memory', message)
    throw error
  }
}

export const SLASH_COMMANDS: SlashCommand[] = [
  {
    name: 'remember',
    description: 'Save a note to memory',
    argumentHint: 'note to save',
    icon: BookmarkSimpleIcon,
    execute: async (args: string, sessionId: string) => {
      await executeRemember(args, sessionId)
    },
  },
]

export function listCommands(): SlashCommand[] {
  return SLASH_COMMANDS
}

function commandMenuItem(command: SlashCommand): SlashMenuItem {
  return {
    kind: 'command',
    name: command.name,
    description: command.description,
    argumentHint: command.argumentHint,
    scope: 'builtin',
    scopeLabel: BUILT_IN_SCOPE_LABEL,
  }
}

function isUserRunnable(entry: EffectiveSkill): boolean {
  return entry.skill.invocation !== 'model'
}

function skillMenuItem(entry: EffectiveSkill): SlashMenuItem {
  return {
    kind: 'skill',
    name: entry.skill.name,
    description: entry.skill.description,
    argumentHint: entry.skill.argumentHint,
    scope: entry.skill.scope,
    scopeLabel: entry.ownerLabel,
  }
}

export function slashMenuItems(skills: readonly EffectiveSkill[]): SlashMenuItem[] {
  const commands = SLASH_COMMANDS.map(commandMenuItem)
  const runnableSkills = skills.filter(isUserRunnable).map(skillMenuItem)
  return [...commands, ...runnableSkills]
}

export function findMenuItem(
  items: readonly SlashMenuItem[],
  name: string
): SlashMenuItem | undefined {
  return items.find((item) => item.name === name)
}

export function findCommand(name: string): SlashCommand | undefined {
  return SLASH_COMMANDS.find((command) => command.name === name)
}

export interface SlashInvocation {
  command: SlashCommand
  commandArgs: string
}

const SLASH_INVOCATION_PATTERN = /^\/(\S+)\s*(.*)$/
const REMEMBER_COMMAND_NAME = 'remember'

export function parseSlashInvocation(text: string): SlashInvocation | null {
  const invocationMatch = SLASH_INVOCATION_PATTERN.exec(text)
  if (!invocationMatch) return null
  const [, commandName, commandArgs] = invocationMatch
  const command = findCommand(commandName)
  if (!command) return null
  return { command: command, commandArgs: commandArgs }
}

function isRememberInvocation(invocation: SlashInvocation): boolean {
  return invocation.command.name === REMEMBER_COMMAND_NAME
}

export function isEmptyRememberInvocation(invocation: SlashInvocation): boolean {
  return isRememberInvocation(invocation) && invocation.commandArgs.trim() === ''
}

export function shouldAskForRememberScope(invocation: SlashInvocation): boolean {
  return isRememberInvocation(invocation) && resolveRememberScope() === 'ask'
}

export interface TypedSkillInvocation {
  name: string
  question: string
}

export function parseSkillInvocation(
  text: string,
  items: readonly SlashMenuItem[]
): TypedSkillInvocation | null {
  const invocationMatch = SLASH_INVOCATION_PATTERN.exec(text)
  if (!invocationMatch) return null
  const [, skillName, question] = invocationMatch
  const skill = findMenuItem(items, skillName)
  if (skill?.kind !== 'skill') return null
  return { name: skillName, question: question.trim() }
}
