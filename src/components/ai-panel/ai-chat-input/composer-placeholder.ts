import type { SlashMenuItem } from '../../../lib/slash-commands'

const SLASH_COMMAND_HINT = '(/ for commands and skills)'
const DEFAULT_ARGUMENT_HINT = 'details'
const PLACEHOLDER_HINT_GAP = '  '

export interface PlaceholderInputs {
  command: SlashMenuItem | null
  externalPlaceholder: string | undefined
  connectionLabel: string
  aiEnabled: boolean
  isConfigured: boolean
}

function commandPlaceholder(command: SlashMenuItem): string {
  const hint = command.argumentHint || DEFAULT_ARGUMENT_HINT
  return `Add ${hint}, or press Enter to run`
}

export function resolvePlaceholder(inputs: PlaceholderInputs): string {
  if (inputs.externalPlaceholder) return inputs.externalPlaceholder
  if (inputs.command) return commandPlaceholder(inputs.command)
  if (!inputs.aiEnabled) return 'AI is disabled — enable it in settings'
  if (!inputs.isConfigured) return 'Configure AI endpoint and model in settings'
  return `Ask about ${inputs.connectionLabel}…${PLACEHOLDER_HINT_GAP}${SLASH_COMMAND_HINT}`
}
