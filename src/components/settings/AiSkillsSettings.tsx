import { useState } from 'react'
import { InfoIcon, PlusIcon } from '@phosphor-icons/react'
import type { AiSkill } from '../../lib/ai-instructions-commands'
import { Button } from '../common/Button'
import { ConfirmDialog } from '../dialogs/ConfirmDialog'
import { ConnectionScopePicker } from './ai-instructions/ConnectionScopePicker'
import type { ScopeTarget } from './ai-instructions/scope-targets'
import { useScopePage, type ScopePage } from './ai-instructions/use-scope-page'
import { SkillCard } from './ai-skills/SkillCard'
import { SkillEditorDialog, type SkillEditorRequest } from './ai-skills/SkillEditorDialog'
import { draftFromSkill, newSkillDraft } from './ai-skills/skill-editor-model'
import { skillRowsFor } from './ai-skills/skill-rows'
import { useSkillsPage, type SkillsPage } from './ai-skills/use-skills-page'

const ICON_SIZE = 16

function newSkillRequest(target: ScopeTarget): SkillEditorRequest {
  return { editing: null, draft: newSkillDraft(target) }
}

function editSkillRequest(skill: AiSkill): SkillEditorRequest {
  return { editing: skill, draft: draftFromSkill(skill) }
}

interface SkillsView {
  page: ScopePage
  skills: SkillsPage
  openEditor: (request: SkillEditorRequest) => void
  requestDelete: (skill: AiSkill) => void
}

function SkillScopeCards({ page, skills, openEditor, requestDelete }: SkillsView) {
  return (
    <div className="flex flex-col gap-0.5">
      {page.targets.map((target) => (
        <SkillCard
          key={`${target.scope}-${target.ownerId ?? ''}`}
          target={target}
          rows={skillRowsFor(target, skills.data.skills, skills.data.effective)}
          connectionName={page.selected?.name ?? ''}
          onAdd={(chosen) => openEditor(newSkillRequest(chosen))}
          onEdit={(skill) => openEditor(editSkillRequest(skill))}
          onDelete={requestDelete}
        />
      ))}
    </div>
  )
}

function SkillsHeading({ page, openEditor }: Pick<SkillsView, 'page' | 'openEditor'>) {
  const narrowest = page.targets[page.targets.length - 1]
  return (
    <div className="mt-5 mb-2 flex items-center gap-2">
      <h3 className="flex-1 text-body font-semibold">Skills</h3>
      <Button
        variant="accent"
        onClick={() => openEditor(newSkillRequest(narrowest))}
        data-testid="ai-skill-new"
      >
        <PlusIcon size={ICON_SIZE} aria-hidden /> New skill
      </Button>
    </div>
  )
}

interface SkillDeleteConfirmProps {
  target: AiSkill | null
  onConfirm: (skill: AiSkill) => void
  onCancel: () => void
}

function SkillDeleteConfirm({ target, onConfirm, onCancel }: SkillDeleteConfirmProps) {
  return (
    <ConfirmDialog
      isOpen={target !== null}
      title="Delete skill"
      message={`Delete /${target?.name ?? ''}? The assistant can no longer use it.`}
      confirmLabel="Delete"
      isDestructive
      warningText={null}
      onConfirm={() => {
        if (target) onConfirm(target)
      }}
      onCancel={onCancel}
    />
  )
}

export function AiSkillsSettings() {
  const page = useScopePage()
  const skills = useSkillsPage(page.selected?.id ?? null)
  const [editor, setEditor] = useState<SkillEditorRequest | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<AiSkill | null>(null)
  const view: SkillsView = {
    page: page,
    skills: skills,
    openEditor: setEditor,
    requestDelete: setDeleteTarget,
  }
  return (
    <div
      data-testid="ai-skills-settings"
      className="text-light-on-surface dark:text-dark-on-surface"
    >
      <p className="mb-4 text-body text-light-on-surface-variant dark:text-dark-on-surface-variant">
        Saved procedures for tasks you repeat. The assistant sees each skill’s name and description
        and loads the full instructions only when you run it with /name or it decides the skill
        fits.
      </p>
      <ConnectionScopePicker
        id="settings-ai-skills-connection"
        title="Show skills for"
        description="A skill in a narrower scope overrides one with the same name."
        connections={page.savedConnections}
        groups={page.connectionGroups}
        value={page.selected?.id ?? null}
        onChange={page.select}
      />
      <SkillsHeading page={page} openEditor={setEditor} />
      <SkillScopeCards {...view} />
      <p className="mt-3 flex items-center gap-2 text-caption text-light-on-surface-variant dark:text-dark-on-surface-variant">
        <InfoIcon size={14} aria-hidden /> Changes apply from the next message, in every chat.
      </p>
      <SkillEditorDialog
        request={editor}
        targets={page.targets}
        skills={skills.data.skills}
        connectionName={page.selected?.name ?? ''}
        onClose={() => setEditor(null)}
        onSaved={() => {
          setEditor(null)
          void skills.reload()
        }}
      />
      <SkillDeleteConfirm
        target={deleteTarget}
        onConfirm={(skill) => {
          setDeleteTarget(null)
          void skills.remove(skill)
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
