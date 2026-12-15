import {
  ChatCircleText,
  Globe,
  MagnifyingGlass,
  SlidersHorizontal,
  type Icon,
} from '@phosphor-icons/react'
import { useFetchModels } from '../../../hooks/useFetchModels'
import { SETTINGS_DEFAULTS, useSettingValue } from '../../../stores/settings-store'
import { Dropdown } from '../../common/Dropdown'
import { TextInput } from '../../common/TextInput'
import { SettingsExpander } from '../SettingsExpander'
import { SettingsRow } from '../SettingsRow'
import { NumericSetting, ReindexRow } from './AiSettingControls'
import {
  DEFAULT_ENDPOINT_PLACEHOLDER,
  resolveModelCategories,
  setPendingSetting,
  type FetchedModel,
  type ModelFetch,
} from './ai-settings-model'
import { useModelFetchOnEndpoint } from './use-ai-model-fetch'

interface SettingProps {
  title: string
  id: string
  settingKey: string
  description?: string
  icon?: Icon
}

function Endpoint({
  settingKey,
  id,
  title,
  placeholder,
  ...row
}: SettingProps & { placeholder: string }) {
  const value = useSettingValue(settingKey)
  return (
    <SettingsRow {...row} title={title}>
      <TextInput
        id={id}
        data-testid={id}
        aria-label={title}
        value={value}
        fieldWidth="wide"
        className="max-w-full"
        placeholder={placeholder}
        onChange={(event) => setPendingSetting(settingKey, event.target.value)}
      />
    </SettingsRow>
  )
}

interface ModelPickerProps extends SettingProps {
  models: FetchedModel[]
  request: ModelFetch
  optional?: boolean
}

function modelGuidance({ models, request, title, description }: ModelPickerProps) {
  const hasChoices = request.loading || models.length > 0
  if (hasChoices) return description
  if (!request.models.length) return 'Enter a server URL to load models.'
  return `No ${title.toLowerCase()}s found.`
}

function ModelPicker(props: ModelPickerProps) {
  const { models, request, settingKey, id, title, optional, icon } = props
  const value = useSettingValue(settingKey)
  const options = models.map((model) => ({ value: model.id, label: model.name || model.id }))
  if (optional) options.unshift({ value: '', label: 'None' })
  const error = request.error
  const hint = error ? (
    <span
      role="alert"
      data-testid={`${id}-error`}
      className="text-light-error dark:text-dark-error"
    >
      {error}
    </span>
  ) : (
    modelGuidance(props)
  )
  const placeholder = request.loading
    ? 'Loading models…'
    : value || `Choose a ${title.toLowerCase()}`
  const disabled = request.loading || (!models.length && !(optional && value))
  return (
    <SettingsRow icon={icon} title={title} description={hint}>
      <div className="w-90 max-w-full">
        <Dropdown
          id={id}
          data-testid={id}
          ariaLabel={title}
          disabled={disabled}
          options={request.loading ? [] : options}
          value={value}
          onChange={(model) => setPendingSetting(settingKey, model)}
          placeholder={placeholder}
        />
      </div>
    </SettingsRow>
  )
}

function ModelParameters() {
  const temperature = useSettingValue('ai.temperature')
  const context = useSettingValue('ai.contextWindow')
  const changed = [
    temperature !== SETTINGS_DEFAULTS['ai.temperature'],
    context !== SETTINGS_DEFAULTS['ai.contextWindow'],
  ].filter(Boolean).length
  return (
    <SettingsExpander
      icon={SlidersHorizontal}
      title="Model parameters"
      summary={changed ? `${changed} changed` : 'Defaults'}
      description="Temperature and context window."
    >
      <NumericSetting
        id="settings-ai-temperature"
        settingKey="ai.temperature"
        title="Temperature"
        description="Higher gives more varied answers. 0 to 2."
        min={0}
        max={2}
        step="0.1"
      />
      <NumericSetting
        id="settings-ai-context-window"
        settingKey="ai.contextWindow"
        title="Context window"
        description="Tokens the model can consider at once."
        min={4096}
        max={2000000}
      />
    </SettingsExpander>
  )
}

function embeddingSummary(endpoint: string, model: string) {
  const unconfigured = !endpoint && !model
  if (unconfigured) return 'Not configured'
  const server = endpoint ? 'separate server' : 'same server'
  return `${model || 'Choose a model'} · ${server}`
}

function ChatSettings({ chatFetch, models }: { chatFetch: ModelFetch; models: FetchedModel[] }) {
  return (
    <>
      <p className="text-body text-light-on-surface-variant dark:text-dark-on-surface-variant">
        Any OpenAI-compatible server, such as Ollama, LM Studio, Jan or vLLM.
      </p>
      <h3 className="mt-6 mb-2 text-body font-semibold">Chat</h3>
      <div className="flex flex-col gap-0.5">
        <Endpoint
          icon={Globe}
          id="settings-ai-endpoint"
          settingKey="ai.endpoint"
          title="Server URL"
          description="Base URL only. /chat/completions is added for you."
          placeholder={DEFAULT_ENDPOINT_PLACEHOLDER}
        />
        <ModelPicker
          icon={ChatCircleText}
          id="settings-ai-model"
          settingKey="ai.model"
          title="Chat model"
          description="Must support tool calling."
          request={chatFetch}
          models={models}
        />
        <ModelParameters />
      </div>
    </>
  )
}

export function AiConnectionSection({ chatFetch }: { chatFetch: ModelFetch }) {
  const endpoint = useSettingValue('ai.endpoint').trim()
  const embeddingEndpoint = useSettingValue('ai.embeddingEndpoint').trim()
  const embeddingModel = useSettingValue('ai.embeddingModel')
  const separate = Boolean(embeddingEndpoint)
  const embeddingFetch = useFetchModels(embeddingEndpoint)
  useModelFetchOnEndpoint(embeddingFetch, separate)
  const categories = resolveModelCategories(chatFetch, embeddingFetch, separate)
  return (
    <>
      <ChatSettings chatFetch={chatFetch} models={categories.chatModels} />
      <h3 className="mt-5 mb-2 text-body font-semibold">Semantic schema search</h3>
      <SettingsExpander
        icon={MagnifyingGlass}
        title="Embeddings"
        description="Optional. Lets the assistant find tables by meaning."
        summary={embeddingSummary(embeddingEndpoint, embeddingModel)}
        defaultOpen={separate || Boolean(embeddingModel)}
      >
        <Endpoint
          id="settings-ai-embedding-endpoint"
          settingKey="ai.embeddingEndpoint"
          title="Embedding server URL"
          description="Leave blank to use the chat server."
          placeholder={endpoint || DEFAULT_ENDPOINT_PLACEHOLDER}
        />
        <ModelPicker
          optional
          id="settings-ai-embedding-model"
          settingKey="ai.embeddingModel"
          title="Embedding model"
          models={categories.embeddingModels}
          request={separate ? embeddingFetch : chatFetch}
        />
        <ReindexRow />
      </SettingsExpander>
    </>
  )
}
