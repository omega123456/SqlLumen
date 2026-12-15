import type { ReactNode } from 'react'
import { InfoIcon } from '@phosphor-icons/react'
import { joinClassNames } from '../../../lib/class-names'
import { FOCUS_RING } from '../../../lib/focus-ring'
import {
  DIALOG_FIELD_LABEL,
  DIALOG_FOOTER_ACTIONS,
  DIALOG_TITLE,
} from '../../../lib/class-names-dialog'
import {
  SKILL_BODY_CHARACTER_LIMIT,
  SKILL_BODY_WARNING_CHARACTERS,
  SKILL_DESCRIPTION_CHARACTER_LIMIT,
  type AiSkill,
  type SkillInvocationMode,
} from '../../../lib/ai-instructions-commands'
import { Button } from '../../common/Button'
import { Dropdown } from '../../common/Dropdown'
import { Textarea } from '../../common/Textarea'
import { TextInput } from '../../common/TextInput'
import { DialogShell } from '../../dialogs/DialogShell'
import { formatCharacterCount, type ScopeTarget } from '../ai-instructions/scope-targets'
import type { SkillEditorDraft } from './skill-editor-model'
import { useSkillEditor, type SkillEditor } from './use-skill-editor'

const DIALOG_MAX_WIDTH = 640
const DESCRIPTION_ROWS = 2
const BODY_ROWS = 5
const CAPTION_ICON_SIZE = 12
const MUTED = 'text-light-on-surface-variant dark:text-dark-on-surface-variant'

interface InvocationChoiceOption {
  value: SkillInvocationMode
  label: string
  hint: string
}

const INVOCATION_CHOICES: InvocationChoiceOption[] = [
  {
    value: 'both',
    label: 'You or the assistant',
    hint: 'In the / menu, and the assistant may load it',
  },
  { value: 'user', label: 'Only you', hint: 'Runs only from the / menu' },
  { value: 'model', label: 'Only the assistant', hint: 'Hidden from the / menu' },
]

const CHOICE_STATES = {
  checked:
    'flex cursor-pointer flex-col items-start gap-0.5 rounded-control border border-light-primary bg-light-primary-a12 px-3 py-2 text-left dark:border-dark-primary dark:bg-dark-primary-a12',
  unchecked:
    'flex cursor-pointer flex-col items-start gap-0.5 rounded-control border border-light-stroke-card px-3 py-2 text-left hover:bg-light-fill-subtle-hover dark:border-dark-stroke-card dark:hover:bg-dark-fill-subtle-hover',
} as const

type CaptionTone = 'muted' | 'info' | 'warning' | 'error'

const CAPTION_TONES: Record<CaptionTone, string> = {
  muted: MUTED,
  info: 'text-light-primary dark:text-dark-primary',
  warning: 'text-light-warning dark:text-dark-warning',
  error: 'text-light-error dark:text-dark-error',
}

function descriptionCounterTone(count: number): CaptionTone {
  if (count > SKILL_DESCRIPTION_CHARACTER_LIMIT) return 'error'
  return 'muted'
}

function bodyCounterTone(count: number): CaptionTone {
  if (count > SKILL_BODY_CHARACTER_LIMIT) return 'error'
  if (count >= SKILL_BODY_WARNING_CHARACTERS) return 'warning'
  return 'muted'
}

function FieldCaption({ children, tone }: { children: ReactNode; tone: CaptionTone }) {
  return (
    <p
      data-tone={tone}
      className={joinClassNames([
        'mt-1.5 flex items-center gap-1 text-size-caption',
        CAPTION_TONES[tone],
      ])}
    >
      {children}
    </p>
  )
}

interface InvocationChoiceProps {
  value: SkillInvocationMode
  onChange: (value: SkillInvocationMode) => void
}

function InvocationChoice({ value, onChange }: InvocationChoiceProps) {
  return (
    <div role="radiogroup" aria-label="Who can run it" className="grid grid-cols-3 gap-1.5">
      {INVOCATION_CHOICES.map((choice) => {
        const checked = choice.value === value
        return (
          <Button
            key={choice.value}
            variant="bare"
            role="radio"
            aria-checked={checked}
            onClick={() => onChange(choice.value)}
            className={joinClassNames([
              CHOICE_STATES[checked ? 'checked' : 'unchecked'],
              FOCUS_RING,
            ])}
          >
            <span className="text-size-row font-semibold text-light-on-surface dark:text-dark-on-surface">
              {choice.label}
            </span>
            <span className={joinClassNames(['text-size-caption', MUTED])}>{choice.hint}</span>
          </Button>
        )
      })}
    </div>
  )
}

export interface SkillEditorRequest {
  editing: AiSkill | null
  draft: SkillEditorDraft
}

export interface SkillEditorDialogProps {
  request: SkillEditorRequest | null
  targets: readonly ScopeTarget[]
  skills: readonly AiSkill[]
  connectionName: string
  onClose: () => void
  onSaved: () => void
}

export function SkillEditorDialog(props: SkillEditorDialogProps) {
  if (!props.request) return null
  return <SkillEditorForm {...props} request={props.request} />
}

type SkillEditorFormProps = SkillEditorDialogProps & { request: SkillEditorRequest }

function SkillIdentityFields({ editor }: { editor: SkillEditor }) {
  const { draft, update } = editor
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={DIALOG_FIELD_LABEL} htmlFor="ai-skill-name">
            Name
          </label>
          <TextInput
            id="ai-skill-name"
            value={draft.name}
            aria-invalid={editor.nameMessage !== null}
            onChange={(event) => update({ name: event.target.value })}
          />
        </div>
        <div>
          <label className={DIALOG_FIELD_LABEL} htmlFor="ai-skill-scope">
            Applies to
          </label>
          <Dropdown
            id="ai-skill-scope"
            ariaLabel="Applies to"
            options={editor.scopeOptions}
            value={draft.targetKey}
            onChange={(value) => update({ targetKey: value })}
          />
        </div>
      </div>
      {editor.nameMessage && <FieldCaption tone="error">{editor.nameMessage}</FieldCaption>}
      {editor.overrideNote && (
        <FieldCaption tone="info">
          <InfoIcon size={CAPTION_ICON_SIZE} aria-hidden /> {editor.overrideNote}
        </FieldCaption>
      )}
    </>
  )
}

function SkillDescriptionField({ editor }: { editor: SkillEditor }) {
  const { draft, update } = editor
  return (
    <div className="mt-4">
      <label className={DIALOG_FIELD_LABEL} htmlFor="ai-skill-description">
        Description
      </label>
      <Textarea
        id="ai-skill-description"
        rows={DESCRIPTION_ROWS}
        value={draft.description}
        onChange={(event) => update({ description: event.target.value })}
      />
      <FieldCaption tone={descriptionCounterTone(draft.description.length)}>
        Say what it does and when to use it. The assistant reads this to decide when to load the
        skill. {formatCharacterCount(draft.description.length, SKILL_DESCRIPTION_CHARACTER_LIMIT)}
      </FieldCaption>
    </div>
  )
}

function SkillUsageFields({ editor }: { editor: SkillEditor }) {
  const { draft, update } = editor
  return (
    <>
      <div className="mt-4">
        <span className={DIALOG_FIELD_LABEL}>Who can run it</span>
        <InvocationChoice
          value={draft.invocation}
          onChange={(value) => update({ invocation: value })}
        />
      </div>
      <div className="mt-4">
        <label className={DIALOG_FIELD_LABEL} htmlFor="ai-skill-hint">
          Argument hint <span className={MUTED}>(optional)</span>
        </label>
        <TextInput
          id="ai-skill-hint"
          value={draft.argumentHint}
          onChange={(event) => update({ argumentHint: event.target.value })}
        />
      </div>
    </>
  )
}

function SkillBodyField({ editor }: { editor: SkillEditor }) {
  const { draft, update } = editor
  return (
    <div className="mt-4">
      <label className={DIALOG_FIELD_LABEL} htmlFor="ai-skill-body">
        Instructions
      </label>
      <Textarea
        id="ai-skill-body"
        rows={BODY_ROWS}
        value={draft.body}
        onChange={(event) => update({ body: event.target.value })}
      />
      <FieldCaption tone={bodyCounterTone(draft.body.length)}>
        Markdown. Loaded only when the skill runs.{' '}
        {formatCharacterCount(draft.body.length, SKILL_BODY_CHARACTER_LIMIT)}
      </FieldCaption>
    </div>
  )
}

function SkillEditorForm(props: SkillEditorFormProps) {
  const editor = useSkillEditor({
    editing: props.request.editing,
    initialDraft: props.request.draft,
    targets: props.targets,
    skills: props.skills,
    connectionName: props.connectionName,
    onSaved: props.onSaved,
  })
  return (
    <DialogShell
      isOpen
      onClose={props.onClose}
      maxWidth={DIALOG_MAX_WIDTH}
      testId="ai-skill-dialog"
      ariaLabel={editor.title}
    >
      <h2 className={DIALOG_TITLE}>{editor.title}</h2>
      <SkillIdentityFields editor={editor} />
      <SkillDescriptionField editor={editor} />
      <SkillUsageFields editor={editor} />
      <SkillBodyField editor={editor} />
      <div className={DIALOG_FOOTER_ACTIONS}>
        <Button
          variant="accent"
          disabled={!editor.canSave}
          onClick={() => void editor.save()}
          data-testid="ai-skill-save"
        >
          Save skill
        </Button>
        <Button onClick={props.onClose}>Cancel</Button>
      </div>
    </DialogShell>
  )
}
