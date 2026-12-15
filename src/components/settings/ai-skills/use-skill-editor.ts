import { useState } from 'react'
import { saveAiSkill, type AiSkill } from '../../../lib/ai-instructions-commands'
import { toErrorMessage } from '../../../lib/error-message'
import type { ScopeTarget } from '../ai-instructions/scope-targets'
import {
  canSaveDraft,
  nameError,
  overrideCaption,
  targetKeyOf,
  type SkillEditorDraft,
} from './skill-editor-model'

export interface SkillEditorSource {
  editing: AiSkill | null
  initialDraft: SkillEditorDraft
  targets: readonly ScopeTarget[]
  skills: readonly AiSkill[]
  connectionName: string
  onSaved: () => void
}

export interface ScopeOption {
  value: string
  label: string
}

export interface SkillEditor {
  draft: SkillEditorDraft
  title: string
  nameMessage: string | null
  overrideNote: string | null
  canSave: boolean
  scopeOptions: ScopeOption[]
  update: (changes: Partial<SkillEditorDraft>) => void
  save: () => Promise<void>
}

function narrowestFirst(targets: readonly ScopeTarget[]): ScopeOption[] {
  return [...targets].reverse().map((target) => ({
    value: targetKeyOf(target),
    label: target.qualifiedLabel,
  }))
}

export function useSkillEditor(source: SkillEditorSource): SkillEditor {
  const [draft, setDraft] = useState<SkillEditorDraft>(source.initialDraft)
  const [saveError, setSaveError] = useState<string | null>(null)
  const editingId = source.editing?.id ?? null
  const context = { draft: draft, skills: source.skills, editingId: editingId }

  const update = (changes: Partial<SkillEditorDraft>) => {
    setSaveError(null)
    setDraft((current) => ({ ...current, ...changes }))
  }

  const save = async () => {
    const target = source.targets.find((candidate) => targetKeyOf(candidate) === draft.targetKey)
    if (!target) return
    try {
      await saveAiSkill({
        id: editingId,
        scope: target.scope,
        ownerId: target.ownerId,
        name: draft.name.trim(),
        description: draft.description,
        argumentHint: draft.argumentHint,
        invocation: draft.invocation,
        body: draft.body,
      })
      source.onSaved()
    } catch (error) {
      setSaveError(toErrorMessage(error))
    }
  }

  return {
    draft: draft,
    title: source.editing ? 'Edit skill' : 'New skill',
    nameMessage: nameError(context) ?? saveError,
    overrideNote: overrideCaption({
      draft: draft,
      skills: source.skills,
      targets: source.targets,
      connectionName: source.connectionName,
    }),
    canSave: canSaveDraft(context),
    scopeOptions: narrowestFirst(source.targets),
    update: update,
    save: save,
  }
}
