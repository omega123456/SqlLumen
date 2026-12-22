import type { AiSkill, EffectiveSkills } from '../../../lib/ai-instructions-commands'
import { recordOwnerKey } from '../../../lib/assistant-owner-keys'
import type { ScopeTarget } from '../ai-instructions/scope-targets'
import { targetKeyOf } from './skill-editor-model'
import type { SkillRowData } from './SkillCard'

function overriddenBySkillId(effective: EffectiveSkills): Map<number, string> {
  const entries = effective.overridden.map(
    (entry) => [entry.skill.id, entry.overriddenBy ?? ''] as const
  )
  return new Map(entries)
}

export function skillRowsFor(
  target: ScopeTarget,
  skills: readonly AiSkill[],
  effective: EffectiveSkills
): SkillRowData[] {
  const key = targetKeyOf(target)
  const overridden = overriddenBySkillId(effective)
  return skills
    .filter((skill) => recordOwnerKey(skill) === key)
    .map((skill) => ({ skill: skill, overriddenBy: overridden.get(skill.id) ?? null }))
}
