import { useCallback, useEffect, useState } from 'react'
import {
  listAiInstructions,
  previewAiInstructions,
  saveAiInstructions,
  type InstructionsPreview,
  type StoredInstructions,
} from '../../../lib/ai-instructions-commands'
import { logFrontend } from '../../../lib/app-log-commands'
import { toErrorMessage } from '../../../lib/error-message'
import { withoutKey } from '../../../lib/record-utils'
import { refreshLoadedProfiles } from '../../../stores/ai-instructions-store'
import { showErrorToast } from '../../../stores/toast-store'
import { ownerKey, recordOwnerKey, type ScopeTarget } from './scope-targets'

function contentByOwner(rows: readonly StoredInstructions[]): Record<string, string> {
  return Object.fromEntries(rows.map((row) => [recordOwnerKey(row), row.content]))
}

function targetKey(target: ScopeTarget): string {
  return ownerKey(target.scope, target.ownerId)
}

export interface InstructionDrafts {
  storedFor: (target: ScopeTarget) => string
  draftFor: (target: ScopeTarget) => string
  isDirty: (target: ScopeTarget) => boolean
  edit: (target: ScopeTarget, text: string) => void
  revert: (target: ScopeTarget) => void
  save: (target: ScopeTarget) => Promise<void>
  preview: InstructionsPreview | null
}

interface LoadedPreview {
  connectionId: string
  preview: InstructionsPreview
}

function logPreviewFailure(error: unknown): void {
  logFrontend('warn', `[AiInstructionsSettings] preview failed: ${toErrorMessage(error)}`)
}

function usePreview(connectionId: string | null) {
  const [loaded, setLoaded] = useState<LoadedPreview | null>(null)
  const reload = useCallback(async () => {
    if (!connectionId) return
    try {
      const preview = await previewAiInstructions(connectionId)
      setLoaded({ connectionId: connectionId, preview: preview })
    } catch (error) {
      logPreviewFailure(error)
    }
  }, [connectionId])
  useEffect(() => {
    if (!connectionId) return
    previewAiInstructions(connectionId)
      .then((preview) => setLoaded({ connectionId: connectionId, preview: preview }))
      .catch(logPreviewFailure)
  }, [connectionId])
  const isCurrent = loaded !== null && loaded.connectionId === connectionId
  return { preview: isCurrent ? loaded.preview : null, reload: reload }
}

export function useInstructionDrafts(connectionId: string | null): InstructionDrafts {
  const [stored, setStored] = useState<Record<string, string>>({})
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const { preview, reload } = usePreview(connectionId)

  useEffect(() => {
    listAiInstructions()
      .then((rows) => setStored(contentByOwner(rows)))
      .catch((error: unknown) =>
        logFrontend('error', `[AiInstructionsSettings] load failed: ${toErrorMessage(error)}`)
      )
  }, [])

  const storedFor = (target: ScopeTarget) => stored[targetKey(target)] ?? ''
  const draftFor = (target: ScopeTarget) => drafts[targetKey(target)] ?? storedFor(target)
  const isDirty = (target: ScopeTarget) => draftFor(target) !== storedFor(target)
  const edit = (target: ScopeTarget, text: string) =>
    setDrafts((current) => ({ ...current, [targetKey(target)]: text }))
  const revert = (target: ScopeTarget) =>
    setDrafts((current) => withoutKey(current, targetKey(target)))

  const save = async (target: ScopeTarget) => {
    try {
      const rows = await saveAiInstructions({
        scope: target.scope,
        ownerId: target.ownerId,
        content: draftFor(target),
      })
      setStored(contentByOwner(rows))
      revert(target)
      await Promise.all([reload(), refreshLoadedProfiles()])
    } catch (error) {
      showErrorToast('Could not save the instructions', toErrorMessage(error))
    }
  }

  return {
    storedFor: storedFor,
    draftFor: draftFor,
    isDirty: isDirty,
    edit: edit,
    revert: revert,
    save: save,
    preview: preview,
  }
}
