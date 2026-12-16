import { useCallback, useState } from 'react'
import {
  deleteMemory,
  moveMemory,
  saveMemory,
  updateMemory,
  type AiMemory,
  type MemoryScope,
  type SaveMemoryRequest,
} from '../../../lib/ai-memory-commands'
import { showErrorToast } from '../../../stores/toast-store'
import type { MemoryOwner } from '../memory/memory-section-model'
import type { MemoryEditDraft } from './MemoryEditorDialog'

function buildSaveRequest(
  scope: MemoryScope,
  content: string,
  ownerId?: string
): SaveMemoryRequest {
  if (scope === 'connection') {
    return { scope: scope, connectionId: ownerId, content: content }
  }
  if (scope === 'group') {
    return { scope: scope, groupId: ownerId, content: content }
  }
  return { scope: scope, content: content }
}

function useAddMemory(loadMemories: () => Promise<void>) {
  return useCallback(
    async (scope: MemoryScope, content: string, ownerId?: string) => {
      try {
        await saveMemory(buildSaveRequest(scope, content, ownerId))
        await loadMemories()
      } catch (error) {
        showErrorToast(`Failed to save memory: ${String(error)}`)
      }
    },
    [loadMemories]
  )
}

function useEditMemory(loadMemories: () => Promise<void>) {
  const [editTarget, setEditTarget] = useState<AiMemory | null>(null)
  const handleUpdate = useCallback(
    async (draft: MemoryEditDraft) => {
      try {
        await updateMemory({
          memoryId: draft.memoryId,
          memoryType: draft.memoryType,
          summary: draft.summary,
          content: draft.content,
        })
        await loadMemories()
        setEditTarget(null)
      } catch (error) {
        showErrorToast(`Failed to update memory: ${String(error)}`)
      }
    },
    [loadMemories]
  )
  return { editTarget, setEditTarget, handleUpdate }
}

function useDeleteMemory(loadMemories: () => Promise<void>) {
  const [deleteTarget, setDeleteTarget] = useState<AiMemory | null>(null)
  const handleDeleteConfirm = useCallback(async () => {
    if (!deleteTarget) return
    try {
      await deleteMemory({ scope: deleteTarget.scope, memoryId: deleteTarget.id })
      await loadMemories()
    } catch (error) {
      showErrorToast(`Failed to delete memory: ${String(error)}`)
    } finally {
      setDeleteTarget(null)
    }
  }, [deleteTarget, loadMemories])
  return { deleteTarget, setDeleteTarget, handleDeleteConfirm }
}

export interface MemoryMove {
  memory: AiMemory
  fromScope: MemoryScope
  target: MemoryOwner
}

function useMoveMemory(loadMemories: () => Promise<void>) {
  return useCallback(
    async ({ memory, fromScope, target }: MemoryMove) => {
      try {
        await moveMemory({
          memoryId: memory.id,
          fromScope: fromScope,
          toScope: target.scope,
          toGroupId: target.groupId,
          toConnectionId: target.connectionId,
          fromGroupId: memory.groupId ?? undefined,
          fromConnectionId: memory.connectionId ?? undefined,
        })
        await loadMemories()
      } catch (error) {
        showErrorToast(`Failed to move memory: ${String(error)}`)
      }
    },
    [loadMemories]
  )
}

export function useMemoryActions(loadMemories: () => Promise<void>) {
  return {
    handleAdd: useAddMemory(loadMemories),
    ...useEditMemory(loadMemories),
    ...useDeleteMemory(loadMemories),
    performMove: useMoveMemory(loadMemories),
  }
}
