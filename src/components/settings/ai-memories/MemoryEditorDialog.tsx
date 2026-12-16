import { useState, type FormEvent } from 'react'
import {
  MEMORY_CONTENT_MAX_CHARS,
  MEMORY_SUMMARY_MAX_CHARS,
  MEMORY_TYPE_OPTIONS,
  type AiMemory,
  type MemoryType,
} from '../../../lib/ai-memory-commands'
import { joinClassNames } from '../../../lib/class-names'
import {
  DIALOG_FIELD_LABEL,
  DIALOG_FOOTER_ACTIONS,
  DIALOG_TITLE,
} from '../../../lib/class-names-dialog'
import { Button } from '../../common/Button'
import { Dropdown } from '../../common/Dropdown'
import { TextInput } from '../../common/TextInput'
import { Textarea } from '../../common/Textarea'
import { DialogShell } from '../../dialogs/DialogShell'
import { formatCharacterCount } from '../ai-instructions/scope-targets'

const DIALOG_MAX_WIDTH = 560
const CONTENT_ROWS = 5
const MUTED = 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
const ERROR = 'text-light-error dark:text-dark-error'

export interface MemoryEditDraft {
  memoryId: number
  memoryType: MemoryType
  summary: string
  content: string
}

export interface MemoryEditorDialogProps {
  memory: AiMemory | null
  onSave: (draft: MemoryEditDraft) => Promise<void>
  onClose: () => void
}

function counterClass(length: number, limit: number): string {
  return joinClassNames(['mt-1 text-size-caption', length > limit ? ERROR : MUTED])
}

interface EditorFormProps {
  memory: AiMemory
  onSave: (draft: MemoryEditDraft) => Promise<void>
  onClose: () => void
}

interface EditorFieldsProps {
  memoryType: MemoryType
  summary: string
  content: string
  onChangeType: (value: MemoryType) => void
  onChangeSummary: (value: string) => void
  onChangeContent: (value: string) => void
}

function MemoryEditorFields(props: EditorFieldsProps) {
  const trimmedSummaryLength = props.summary.trim().length
  const trimmedContentLength = props.content.trim().length
  return (
    <>
      <div className="mt-4">
        <label className={DIALOG_FIELD_LABEL} htmlFor="ai-memory-edit-type">
          Type
        </label>
        <Dropdown
          id="ai-memory-edit-type"
          data-testid="ai-memory-edit-type"
          ariaLabel="Memory type"
          options={MEMORY_TYPE_OPTIONS}
          value={props.memoryType}
          onChange={props.onChangeType}
        />
      </div>
      <div className="mt-4">
        <label className={DIALOG_FIELD_LABEL} htmlFor="ai-memory-edit-summary">
          Summary
        </label>
        <TextInput
          id="ai-memory-edit-summary"
          data-testid="ai-memory-edit-summary"
          value={props.summary}
          onChange={(event) => props.onChangeSummary(event.target.value)}
        />
        <p className={counterClass(trimmedSummaryLength, MEMORY_SUMMARY_MAX_CHARS)}>
          Short one-line hook shown in the assistant&apos;s memory index.{' '}
          {formatCharacterCount(trimmedSummaryLength, MEMORY_SUMMARY_MAX_CHARS)}
        </p>
      </div>
      <div className="mt-4">
        <label className={DIALOG_FIELD_LABEL} htmlFor="ai-memory-edit-content">
          Details
        </label>
        <Textarea
          id="ai-memory-edit-content"
          data-testid="ai-memory-edit-content"
          rows={CONTENT_ROWS}
          value={props.content}
          onChange={(event) => props.onChangeContent(event.target.value)}
        />
        <p className={counterClass(trimmedContentLength, MEMORY_CONTENT_MAX_CHARS)}>
          Full note recalled when relevant.{' '}
          {formatCharacterCount(trimmedContentLength, MEMORY_CONTENT_MAX_CHARS)}
        </p>
      </div>
    </>
  )
}

function MemoryEditorForm({ memory, onSave, onClose }: EditorFormProps) {
  const [memoryType, setMemoryType] = useState<MemoryType>(memory.memoryType)
  const [summary, setSummary] = useState(memory.summary)
  const [content, setContent] = useState(memory.content)
  const [saving, setSaving] = useState(false)

  const trimmedSummary = summary.trim()
  const trimmedContent = content.trim()
  const isInvalid =
    trimmedSummary.length === 0 ||
    trimmedSummary.length > MEMORY_SUMMARY_MAX_CHARS ||
    trimmedContent.length === 0 ||
    trimmedContent.length > MEMORY_CONTENT_MAX_CHARS

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isInvalid || saving) return
    setSaving(true)
    void onSave({
      memoryId: memory.id,
      memoryType: memoryType,
      summary: trimmedSummary,
      content: trimmedContent,
    }).finally(() => setSaving(false))
  }

  return (
    <DialogShell
      isOpen
      onClose={onClose}
      maxWidth={DIALOG_MAX_WIDTH}
      fillMaxWidth
      testId="ai-memory-editor-dialog"
      ariaLabel="Edit memory"
      formProps={{ onSubmit: handleSubmit }}
    >
      <h2 className={DIALOG_TITLE}>Edit memory</h2>
      <MemoryEditorFields
        memoryType={memoryType}
        summary={summary}
        content={content}
        onChangeType={setMemoryType}
        onChangeSummary={setSummary}
        onChangeContent={setContent}
      />
      <div className={DIALOG_FOOTER_ACTIONS}>
        <Button type="button" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant="accent"
          data-testid="ai-memory-edit-save"
          disabled={isInvalid || saving}
        >
          Save
        </Button>
      </div>
    </DialogShell>
  )
}

export function MemoryEditorDialog({ memory, onSave, onClose }: MemoryEditorDialogProps) {
  if (!memory) return null
  return <MemoryEditorForm key={memory.id} memory={memory} onSave={onSave} onClose={onClose} />
}
