import {
  findCommand,
  parseSkillInvocation,
  parseSlashInvocation,
  type SlashInvocation,
  type SlashMenuItem,
} from '../../../lib/slash-commands'
import type { ComposerCommand } from '../../../stores/ai-store/sessions'

export interface QuestionSubmission {
  question: string
  skill?: string
}

export type SendIntent =
  | { kind: 'nothing' }
  | { kind: 'command'; invocation: SlashInvocation }
  | { kind: 'ask'; submission: QuestionSubmission }

export interface SendIntentSource {
  text: string
  command: ComposerCommand | null
  items: readonly SlashMenuItem[]
}

function chipIntent(command: ComposerCommand, text: string): SendIntent {
  if (command.kind === 'skill') {
    return { kind: 'ask', submission: { question: text, skill: command.name } }
  }
  const builtIn = findCommand(command.name)
  if (!builtIn) return { kind: 'nothing' }
  return { kind: 'command', invocation: { command: builtIn, commandArgs: text } }
}

export function resolveSendIntent({ text, command, items }: SendIntentSource): SendIntent {
  if (command) return chipIntent(command, text)
  if (!text) return { kind: 'nothing' }
  const invocation = parseSlashInvocation(text)
  if (invocation) return { kind: 'command', invocation: invocation }
  const typedSkill = parseSkillInvocation(text, items)
  if (typedSkill) {
    return { kind: 'ask', submission: { question: typedSkill.question, skill: typedSkill.name } }
  }
  return { kind: 'ask', submission: { question: text } }
}
