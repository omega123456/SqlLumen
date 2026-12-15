import { invokeArgumentCommand, invokeCommand, NO_ARGUMENTS } from './ipc/dispatch'
import type { AssistantScope } from '../types/assistant'

export type { AssistantScope } from '../types/assistant'

export type SkillInvocationMode = 'both' | 'user' | 'model'

export const INSTRUCTIONS_CHARACTER_LIMIT = 8_000
export const INSTRUCTIONS_WARNING_CHARACTERS = 6_400
export const SKILL_BODY_CHARACTER_LIMIT = 20_000
export const SKILL_BODY_WARNING_CHARACTERS = 16_000
export const SKILL_DESCRIPTION_CHARACTER_LIMIT = 1_024
export const SKILL_NAME_CHARACTER_LIMIT = 64
export const BUILT_IN_COMMAND_NAMES: ReadonlySet<string> = new Set(['remember'])

export interface StoredInstructions {
  id: number
  scope: AssistantScope
  groupId: string | null
  connectionId: string | null
  content: string
  updatedAt: string
}

export interface InstructionEntry {
  scope: AssistantScope
  ownerLabel: string
  content: string
}

export interface InstructionsPreview {
  entries: InstructionEntry[]
  composed: string | null
  tokens: number
}

export interface AiSkill {
  id: number
  scope: AssistantScope
  groupId: string | null
  connectionId: string | null
  name: string
  description: string
  argumentHint: string
  invocation: SkillInvocationMode
  body: string
  createdAt: string
  updatedAt: string
}

export interface EffectiveSkill {
  skill: AiSkill
  ownerLabel: string
  overriddenBy?: string
}

export interface EffectiveSkills {
  skills: EffectiveSkill[]
  overridden: EffectiveSkill[]
}

export interface SaveInstructionsRequest {
  scope: AssistantScope
  ownerId: string | null
  content: string
}

export interface SkillDraft {
  name: string
  description: string
  argumentHint: string
  invocation: SkillInvocationMode
  body: string
}

export interface SaveSkillRequest extends SkillDraft {
  id: number | null
  scope: AssistantScope
  ownerId: string | null
}

export function listAiInstructions(): Promise<StoredInstructions[]> {
  return invokeArgumentCommand({ command: 'list_ai_instructions', argument: NO_ARGUMENTS })
}

export function saveAiInstructions(
  request: SaveInstructionsRequest
): Promise<StoredInstructions[]> {
  return invokeCommand({ command: 'save_ai_instructions', payload: request })
}

export function previewAiInstructions(connectionId: string): Promise<InstructionsPreview> {
  return invokeArgumentCommand({
    command: 'preview_ai_instructions',
    argument: { connectionId: connectionId },
  })
}

export function listAiSkills(): Promise<AiSkill[]> {
  return invokeArgumentCommand({ command: 'list_ai_skills', argument: NO_ARGUMENTS })
}

export function saveAiSkill(request: SaveSkillRequest): Promise<AiSkill> {
  return invokeCommand({ command: 'save_ai_skill', payload: request })
}

export function deleteAiSkill(id: number): Promise<void> {
  return invokeArgumentCommand({ command: 'delete_ai_skill', argument: { id: id } })
}

export function listEffectiveSkills(connectionId: string): Promise<EffectiveSkills> {
  return invokeArgumentCommand({
    command: 'list_effective_skills',
    argument: { connectionId: connectionId },
  })
}
