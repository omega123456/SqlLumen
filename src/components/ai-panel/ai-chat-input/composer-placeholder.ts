import type { SlashMenuItem } from '../../../lib/slash-commands'

const DEFAULT_ARGUMENT_HINT = 'details'

export interface PlaceholderInputs {
  command: SlashMenuItem | null
  isGenerating: boolean
  aiEnabled: boolean
  isConfigured: boolean
}

function commandPlaceholder(command: SlashMenuItem): string {
  const hint = command.argumentHint || DEFAULT_ARGUMENT_HINT
  return `Add ${hint}, or press Enter to run`
}

export function resolvePlaceholder(inputs: PlaceholderInputs): string {
  if (inputs.isGenerating) return 'Draft your next question'
  if (inputs.command) return commandPlaceholder(inputs.command)
  if (!inputs.aiEnabled) return 'AI is disabled — enable it in settings'
  if (!inputs.isConfigured) return 'Configure AI endpoint and model in settings'
  return 'Ask a question, or type / for commands'
}
