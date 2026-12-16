import { BookmarkIcon, InfoIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { setSetting } from '../../lib/tauri-commands'
import { useSettingsStore } from '../../stores/settings-store'
import { showErrorToast } from '../../stores/toast-store'
import { Dropdown } from '../common/Dropdown'
import { ConfirmDialog } from '../dialogs/ConfirmDialog'
import { SettingsRow } from './SettingsRow'
import { MemoryEditorDialog } from './ai-memories/MemoryEditorDialog'
import { MemoryTree } from './ai-memories/MemoryTree'
import { useMemoryActions } from './ai-memories/use-memory-actions'
import { useMemoryDragState } from './ai-memories/use-memory-drag-state'
import { useMemoryStore } from './ai-memories/use-memory-store'
import { REMEMBER_SCOPE_OPTIONS, resolveRememberScope } from './ai-settings/ai-settings-model'

const SCOPE_KEY = 'ai.rememberScope'
const SCOPE_LABEL = 'Default scope for /remember'

function commitRememberScope(value: string) {
  const { settings, pendingChanges } = useSettingsStore.getState()
  const remaining = { ...pendingChanges }
  delete remaining[SCOPE_KEY]
  useSettingsStore.setState({
    settings: { ...settings, [SCOPE_KEY]: value },
    pendingChanges: remaining,
    isDirty: Object.keys(remaining).length > 0,
  })
}

function RememberScopeRow() {
  const scope = useSettingsStore((state) => state.getSetting(SCOPE_KEY))
  const [saving, setSaving] = useState(false)
  async function saveScope(value: string) {
    setSaving(true)
    try {
      await setSetting(SCOPE_KEY, value)
      commitRememberScope(value)
    } catch (error) {
      showErrorToast(`Failed to save the default memory scope: ${String(error)}`)
    } finally {
      setSaving(false)
    }
  }
  return (
    <SettingsRow
      icon={BookmarkIcon}
      title={SCOPE_LABEL}
      description="Where /remember saves when you don’t name a scope."
    >
      <div className="w-50 max-w-full">
        <Dropdown
          id="settings-ai-remember-scope"
          data-testid="settings-ai-remember-scope"
          ariaLabel={SCOPE_LABEL}
          options={REMEMBER_SCOPE_OPTIONS}
          value={resolveRememberScope(scope)}
          disabled={saving}
          onChange={(value) => void saveScope(value)}
        />
      </div>
    </SettingsRow>
  )
}

export function AiMemoriesSettings() {
  const { savedConnections, connectionGroups, memories, loading, loadMemories } = useMemoryStore()
  const {
    handleAdd,
    editTarget,
    setEditTarget,
    handleUpdate,
    deleteTarget,
    setDeleteTarget,
    handleDeleteConfirm,
    performMove,
  } = useMemoryActions(loadMemories)
  const dragState = useMemoryDragState(memories, performMove)

  return (
    <div
      data-testid="ai-memories-settings"
      className="text-light-on-surface dark:text-dark-on-surface"
    >
      <p className="mb-4 text-body text-light-on-surface-variant dark:text-dark-on-surface-variant">
        Structured notes the assistant indexes, recalls, and maintains for each connection.
      </p>
      <RememberScopeRow />
      <h3 className="mt-5 mb-2 text-body font-semibold">Saved memories</h3>
      {!loading && (
        <MemoryTree
          memories={memories}
          connectionGroups={connectionGroups}
          savedConnections={savedConnections}
          handlers={{
            dragState: dragState,
            onRequestEdit: setEditTarget,
            onRequestDelete: setDeleteTarget,
            onAdd: handleAdd,
            onMove: performMove,
          }}
        />
      )}
      <p className="mt-3 flex items-center gap-2 text-caption text-light-on-surface-variant dark:text-dark-on-surface-variant">
        <InfoIcon size={14} aria-hidden /> Changes on this page apply right away.
      </p>
      <MemoryEditorDialog
        memory={editTarget}
        onSave={handleUpdate}
        onClose={() => setEditTarget(null)}
      />
      <ConfirmDialog
        isOpen={deleteTarget !== null}
        title="Delete memory"
        message="Are you sure you want to delete this memory?"
        confirmLabel="Delete"
        isDestructive
        warningText={null}
        onConfirm={() => void handleDeleteConfirm()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
