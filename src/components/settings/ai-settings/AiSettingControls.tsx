import { useState } from 'react'
import type { Icon } from '@phosphor-icons/react'
import { Button } from '../../common/Button'
import { TextInput } from '../../common/TextInput'
import { ConfirmDialog } from '../../dialogs/ConfirmDialog'
import { useSettingsStore, useSettingValue } from '../../../stores/settings-store'
import { useSchemaIndexStore } from '../../../stores/schema-index-store'
import { SettingsRow } from '../SettingsRow'
import { SettingsCaption } from '../SettingsField'
import { forceReindexAllSessions, setPendingSetting } from './ai-settings-model'
import { useBuildingConnections, useIndexSummary } from './use-ai-model-fetch'

interface NumericSettingProps {
  icon?: Icon
  settingKey: string
  title: string
  description: string
  id: string
  min: number
  max: number
  step?: string
  disabled?: boolean
  placeholder?: string
}

export function NumericSetting({
  icon,
  settingKey,
  title,
  description,
  id,
  disabled,
  ...limits
}: NumericSettingProps) {
  const value = useSettingValue(settingKey)
  const error = useSettingsStore((state) => state.validationErrors[settingKey])
  const validate = useSettingsStore((state) => state.validateSetting)
  const hintId = `${id}-help`
  const errorId = `${id}-error`
  const hint = (
    <>
      <span id={hintId}>{description}</span>
      {error && (
        <SettingsCaption id={errorId} tone="error" data-testid={errorId}>
          {error}
        </SettingsCaption>
      )}
    </>
  )
  return (
    <SettingsRow icon={icon} title={title} description={hint} disabled={disabled}>
      <TextInput
        {...limits}
        type="number"
        id={id}
        data-testid={id}
        aria-label={title}
        aria-describedby={error ? `${hintId} ${errorId}` : hintId}
        invalid={Boolean(error)}
        aria-invalid={Boolean(error)}
        fieldWidth="narrow"
        disabled={disabled}
        value={value}
        onChange={(event) => setPendingSetting(settingKey, event.target.value)}
        onBlur={() => validate(settingKey)}
      />
    </SettingsRow>
  )
}

export function ReindexRow() {
  const [confirming, setConfirming] = useState(false)
  const isBuilding = useBuildingConnections().length > 0
  const hasSessions = useSchemaIndexStore((state) => Object.keys(state.sessionToProfile).length > 0)
  const summary = useIndexSummary()
  const close = () => setConfirming(false)
  const confirmReindex = () => void forceReindexAllSessions().finally(close)
  const description = hasSessions
    ? 'Rebuilds the schema index for all open connections.'
    : 'Open a connection to rebuild its schema index.'
  const progress = (
    <span data-testid="ai-reindex-status" role="status">
      {summary}
    </span>
  )
  return (
    <div data-testid="ai-reindex-row">
      <SettingsRow title="Schema index" description={isBuilding ? progress : description}>
        <Button
          onClick={() => setConfirming(true)}
          disabled={isBuilding || !hasSessions}
          data-testid="ai-force-reindex-btn"
        >
          {isBuilding ? 'Reindexing...' : 'Rebuild index'}
        </Button>
      </SettingsRow>
      <ConfirmDialog
        isOpen={confirming}
        title="Force reindex vector DB"
        message="This will wipe the current schema index and rebuild it from scratch for all active connections. This may take a few minutes."
        confirmLabel="Reindex"
        isDestructive
        warningText={null}
        isLoading={isBuilding}
        onConfirm={confirmReindex}
        onCancel={close}
      />
    </div>
  )
}
