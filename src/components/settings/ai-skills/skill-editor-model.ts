import {
  BUILT_IN_COMMAND_NAMES,
  SKILL_BODY_CHARACTER_LIMIT,
  SKILL_DESCRIPTION_CHARACTER_LIMIT,
  SKILL_NAME_CHARACTER_LIMIT,
  type AiSkill,
  type SkillDraft,
} from '../../../lib/ai-instructions-commands'
import { ownerKey, recordOwnerKey } from '../../../lib/assistant-owner-keys'
import type { ScopeTarget } from '../ai-instructions/scope-targets'

const SKILL_NAME_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/

export interface SkillEditorDraft extends SkillDraft {
  targetKey: string
}

export function newSkillDraft(target: ScopeTarget): SkillEditorDraft {
  return {
    targetKey: targetKeyOf(target),
    name: '',
    description: '',
    argumentHint: '',
    invocation: 'both',
    body: '',
  }
}

export function draftFromSkill(skill: AiSkill): SkillEditorDraft {
  return {
    targetKey: recordOwnerKey(skill),
    name: skill.name,
    description: skill.description,
    argumentHint: skill.argumentHint,
    invocation: skill.invocation,
    body: skill.body,
  }
}

export interface DraftContext {
  draft: SkillEditorDraft
  skills: readonly AiSkill[]
  editingId: number | null
}

export function targetKeyOf(target: ScopeTarget): string {
  return ownerKey(target.scope, target.ownerId)
}

interface NamedOwner {
  ownerKey: string
  name: string
}

function isSkillOf(skill: AiSkill, owner: NamedOwner): boolean {
  const sameOwner = recordOwnerKey(skill) === owner.ownerKey
  const sameName = skill.name === owner.name
  return sameOwner && sameName
}

function isDuplicate({ draft, skills, editingId }: DraftContext): boolean {
  const owner = { ownerKey: draft.targetKey, name: draft.name.trim() }
  return skills.some((skill) => {
    const isOtherSkill = skill.id !== editingId
    const matchesOwner = isSkillOf(skill, owner)
    return isOtherSkill && matchesOwner
  })
}

export function nameError(context: DraftContext): string | null {
  const name = context.draft.name.trim()
  if (name === '') return null
  const tooLong = name.length > SKILL_NAME_CHARACTER_LIMIT
  if (tooLong) {
    return `Use at most ${SKILL_NAME_CHARACTER_LIMIT} characters`
  }
  if (!SKILL_NAME_PATTERN.test(name)) {
    return 'Use lowercase letters, digits and single hyphens, like check-naming'
  }
  if (BUILT_IN_COMMAND_NAMES.has(name)) return `/${name} is a built-in command`
  if (isDuplicate(context)) return `A skill named /${name} already exists in this scope`
  return null
}

export function canSaveDraft(context: DraftContext): boolean {
  const { draft } = context
  const hasName = draft.name.trim() !== ''
  const hasDescription = draft.description.trim() !== ''
  const hasBody = draft.body.trim() !== ''
  const descriptionFits = draft.description.length <= SKILL_DESCRIPTION_CHARACTER_LIMIT
  const bodyFits = draft.body.length <= SKILL_BODY_CHARACTER_LIMIT
  const isValid = nameError(context) === null
  const isComplete = hasName && hasDescription && hasBody
  return isComplete && descriptionFits && bodyFits && isValid
}

export interface OverrideSource {
  draft: SkillEditorDraft
  skills: readonly AiSkill[]
  targets: readonly ScopeTarget[]
  connectionName: string
}

function broaderTargets(source: OverrideSource): readonly ScopeTarget[] {
  const chosenIndex = source.targets.findIndex(
    (target) => targetKeyOf(target) === source.draft.targetKey
  )
  return source.targets.slice(0, Math.max(chosenIndex, 0))
}

export function overrideCaption(source: OverrideSource): string | null {
  const name = source.draft.name.trim()
  if (name === '') return null
  const hasSkillNamed = (target: ScopeTarget) => {
    const owner = { ownerKey: targetKeyOf(target), name: name }
    return source.skills.some((skill) => isSkillOf(skill, owner))
  }
  const narrowestBroaderFirst = [...broaderTargets(source)].reverse()
  const shadowed = narrowestBroaderFirst.find(hasSkillNamed)
  if (!shadowed) return null
  return `Overrides ${shadowed.heading.title}’s /${name} on ${source.connectionName}.`
}
