import { useCallback, useEffect, useState } from 'react'
import {
  previewAiInstructions,
  type InstructionsPreview,
} from '../../../lib/ai-instructions-commands'
import { logFrontend } from '../../../lib/app-log-commands'
import { toErrorMessage } from '../../../lib/error-message'
import {
  draftInstructionsFor,
  hasUnsavedInstructionsFor,
  loadStoredInstructions,
  refreshLoadedProfiles,
  saveInstructions,
  useAiInstructionsStore,
} from '../../../stores/ai-instructions-store'
import { showErrorToast } from '../../../stores/toast-store'
import type { ScopeTarget } from './scope-targets'

export interface InstructionDrafts {
  draftFor: (target: ScopeTarget) => string
  isDirty: (target: ScopeTarget) => boolean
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
  const instructions = useAiInstructionsStore()
  const { preview, reload } = usePreview(connectionId)

  useEffect(() => {
    void loadStoredInstructions()
  }, [])

  const save = async (target: ScopeTarget) => {
    try {
      await saveInstructions(target)
      await Promise.all([reload(), refreshLoadedProfiles()])
    } catch (error) {
      showErrorToast('Could not save the instructions', toErrorMessage(error))
    }
  }

  return {
    draftFor: (target) => draftInstructionsFor(instructions, target),
    isDirty: (target) => hasUnsavedInstructionsFor(instructions, target),
    save: save,
    preview: preview,
  }
}
