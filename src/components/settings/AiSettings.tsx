import { Sparkle } from '@phosphor-icons/react'
import { useFetchModels } from '../../hooks/useFetchModels'
import { useSettingsStore, useSettingValue } from '../../stores/settings-store'
import { Button } from '../common/Button'
import { Switch } from '../common/Switch'
import { AssistantAccess } from './ai-settings/AssistantAccess'
import { AiConnectionSection } from './ai-settings/AiSettingsSections'
import { isChatModel, setPendingSetting, type ModelFetch } from './ai-settings/ai-settings-model'
import { useIndexSummary, useModelFetchOnEndpoint } from './ai-settings/use-ai-model-fetch'

interface AiSettingsProps {
  page?: 'ai' | 'ai-connection'
}

function assistantStatus(endpoint: string, fetch: ModelFetch, model: string) {
  if (!endpoint) return { label: 'Set up needed', ready: false }
  const host = URL.canParse(endpoint) ? new URL(endpoint).host : 'the chat server'
  if (fetch.loading) return { label: `Loading models from ${host}`, ready: false }
  if (fetch.error) return { label: `Can’t load models from ${host}`, ready: false }
  const available = fetch.models.some(
    (candidate) => candidate.id === model && isChatModel(candidate)
  )
  if (!available) return { label: 'Choose a chat model', ready: false }
  return { label: `Ready · ${model} on ${host}`, ready: true }
}

function AssistantStatus({ chatFetch }: { chatFetch: ModelFetch }) {
  const enabled = useSettingValue('ai.enabled') === 'true'
  const endpoint = useSettingValue('ai.endpoint').trim()
  const model = useSettingValue('ai.model')
  const index = useIndexSummary()
  const navigate = useSettingsStore((state) => state.setActiveSection)
  const { label, ready } = enabled
    ? assistantStatus(endpoint, chatFetch, model)
    : { label: 'Off · Shows the assistant pane in every connection when turned on.', ready: false }
  const needsSetup = enabled && !ready && !chatFetch.loading
  return (
    <div
      data-testid="settings-ai-enabled"
      className="flex flex-wrap items-center gap-4 rounded-card border border-light-stroke-card bg-light-surface-container-high px-5 py-4 dark:border-dark-stroke-card dark:bg-dark-surface-container-high"
    >
      <span className="flex size-10 items-center justify-center rounded-round bg-light-primary text-light-on-primary dark:bg-dark-primary dark:text-dark-on-primary">
        <Sparkle size={22} weight="fill" aria-hidden />
      </span>
      <div className="min-w-0 flex-1 wrap-anywhere">
        <h3 className="text-subtitle font-semibold">AI assistant</h3>
        <p
          role="status"
          className="text-caption text-light-on-surface-variant dark:text-dark-on-surface-variant"
        >
          {ready && (
            <span className="mr-1.5 inline-block size-2 rounded-round bg-light-tertiary dark:bg-dark-tertiary" />
          )}
          {label}
          {ready && ` · ${index}`}
        </p>
      </div>
      {needsSetup && <Button onClick={() => navigate('ai-connection')}>Set up connection</Button>}
      <Switch
        aria-label="Enable AI assistant"
        checked={enabled}
        onChange={(event) => setPendingSetting('ai.enabled', String(event.target.checked))}
      />
    </div>
  )
}

export function AiSettings({ page = 'ai' }: AiSettingsProps) {
  const enabled = useSettingValue('ai.enabled') === 'true'
  const endpoint = useSettingValue('ai.endpoint').trim()
  const chatFetch = useFetchModels(endpoint)
  const showConnection = page === 'ai-connection'
  const fetchChat = Boolean(endpoint) && (enabled || showConnection)
  useModelFetchOnEndpoint(chatFetch, fetchChat)
  return (
    <div
      data-testid={showConnection ? 'settings-ai-connection' : 'settings-ai'}
      className="text-light-on-surface dark:text-dark-on-surface"
    >
      {showConnection ? (
        <AiConnectionSection chatFetch={chatFetch} />
      ) : (
        <>
          <AssistantStatus chatFetch={chatFetch} />
          <AssistantAccess />
        </>
      )}
    </div>
  )
}
