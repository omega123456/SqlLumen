import { useFetchModels } from '../../../hooks/useFetchModels'
import { Dropdown } from '../../common/Dropdown'
import { TextInput } from '../../common/TextInput'
import { SettingsCaption } from '../SettingsField'
import { SettingsSection } from '../SettingsSection'
import {
  AI_REASONING_BUDGET_MAX,
  AI_REASONING_BUDGET_MIN,
  useSettingsStore,
  useSettingValue,
} from '../../../stores/settings-store'
import {
  REASONING_BUDGET_SETTING_KEY,
  REASONING_LEVEL_OPTIONS,
  REASONING_LEVEL_SETTING_KEY,
  resolveReasoningLevel,
} from '../../../stores/ai-store/reasoning'
import {
  DEFAULT_ENDPOINT_PLACEHOLDER,
  GRAPH_FIELDS,
  GENERATION_FIELDS,
  RANKING_FIELDS,
  REMEMBER_SCOPE_OPTIONS,
  hasEnabledEndpoint,
  resolveModelCategories,
  resolveRememberScope,
  setPendingSetting,
  type ModelFetch,
} from './ai-settings-model'
import {
  useBuildingConnections,
  useChatModelFetchOnEndpoint,
  useModelFetchOnEndpoint,
} from './use-ai-model-fetch'
import { FetchStatus, ModelCategoryGrids } from './ModelCategoryGrids'
import { EndpointField, NumericSettingGrid, ReindexRow } from './AiSettingControls'
import { SETTINGS_MUTED_FIELD_LABEL } from '../../../lib/class-names-settings'

interface ModelListSectionProps {
  chatFetch: ModelFetch
  embeddingFetch: ModelFetch
  hasEmbeddingUrl: boolean
  onRequestReindex: () => void
}

function ModelListSection({
  chatFetch,
  embeddingFetch,
  hasEmbeddingUrl,
  onRequestReindex,
}: ModelListSectionProps) {
  const model = useSettingValue('ai.model')
  const embeddingModel = useSettingValue('ai.embeddingModel')
  const buildingConnections = useBuildingConnections()
  const modelCategories = resolveModelCategories(chatFetch, embeddingFetch, hasEmbeddingUrl)
  return (
    <div className="mt-3" data-testid="ai-model-list-section">
      <p
        className="mb-3 text-size-caption text-light-on-surface-variant dark:text-dark-on-surface-variant wrap-break-word"
        data-testid="ai-helper-text"
      >
        Models are grouped by type. The chat model must support native tool calling; an embedding
        model is optional and only enables semantic schema search.
      </p>

      <FetchStatus
        modelFetch={chatFetch}
        loadingTestId="ai-models-loading"
        errorTestId="ai-models-error"
        loadingText="Loading models..."
      />

      <ModelCategoryGrids
        categories={modelCategories}
        embeddingFetch={embeddingFetch}
        selection={{
          chatModel: model,
          embeddingModel: embeddingModel,
          onSelectChatModel: (modelId) => setPendingSetting('ai.model', modelId),
          onSelectEmbeddingModel: (modelId) => setPendingSetting('ai.embeddingModel', modelId),
        }}
      />

      <ReindexRow buildingConnections={buildingConnections} onRequestReindex={onRequestReindex} />
    </div>
  )
}

interface AiConnectionSectionProps {
  aiEnabled: boolean
  onRequestReindex: () => void
}

export function AiConnectionSection({ aiEnabled, onRequestReindex }: AiConnectionSectionProps) {
  const endpoint = useSettingValue('ai.endpoint')
  const embeddingEndpoint = useSettingValue('ai.embeddingEndpoint')
  const chatFetch = useFetchModels(endpoint)
  const embeddingFetch = useFetchModels(embeddingEndpoint)
  useChatModelFetchOnEndpoint(chatFetch, hasEnabledEndpoint(aiEnabled, endpoint))
  useModelFetchOnEndpoint(embeddingFetch, hasEnabledEndpoint(aiEnabled, embeddingEndpoint))

  const chatUrl = endpoint.trim()
  const embeddingUrl = embeddingEndpoint.trim()
  const hasEmbeddingUrl = embeddingUrl.length > 0
  const hasAnyUrl = Boolean(chatUrl || embeddingUrl)
  const showsModelList = aiEnabled && hasAnyUrl

  return (
    <SettingsSection
      title="Connection"
      description="Configure the base URLs for an OpenAI-compatible service (e.g. Ollama, Jan, vLLM). Enter base URLs only — paths like /chat/completions are appended automatically. A separate embedding URL is optional."
    >
      <EndpointField
        settingKey="ai.endpoint"
        id="settings-ai-endpoint"
        label="Chat Base URL"
        placeholder={DEFAULT_ENDPOINT_PLACEHOLDER}
        disabled={!aiEnabled}
      />

      <EndpointField
        settingKey="ai.embeddingEndpoint"
        id="settings-ai-embedding-endpoint"
        label="Embedding Base URL (optional)"
        placeholder={chatUrl || DEFAULT_ENDPOINT_PLACEHOLDER}
        disabled={!aiEnabled}
      >
        <p
          className="mb-3 text-size-caption text-light-on-surface-variant dark:text-dark-on-surface-variant wrap-break-word"
          data-testid="ai-embedding-helper-text"
        >
          When blank, the chat URL is used for embeddings. Fill this in only if your embedding
          provider is hosted at a different address.
        </p>
      </EndpointField>

      {showsModelList && (
        <ModelListSection
          chatFetch={chatFetch}
          embeddingFetch={embeddingFetch}
          hasEmbeddingUrl={hasEmbeddingUrl}
          onRequestReindex={onRequestReindex}
        />
      )}
    </SettingsSection>
  )
}

function ThinkingBudgetField({ aiEnabled }: { aiEnabled: boolean }) {
  const reasoningBudget = useSettingValue(REASONING_BUDGET_SETTING_KEY)
  const validateSetting = useSettingsStore((state) => state.validateSetting)
  const budgetError = useSettingsStore(
    (state) => state.validationErrors[REASONING_BUDGET_SETTING_KEY] ?? null
  )
  return (
    <div className="mt-2">
      <label htmlFor="settings-ai-reasoning-budget" className={SETTINGS_MUTED_FIELD_LABEL}>
        Thinking budget
      </label>
      <TextInput
        id="settings-ai-reasoning-budget"
        type="number"
        min={AI_REASONING_BUDGET_MIN}
        max={AI_REASONING_BUDGET_MAX}
        placeholder="Level default"
        value={reasoningBudget}
        invalid={budgetError !== null}
        aria-invalid={budgetError !== null}
        aria-describedby={
          budgetError !== null
            ? 'settings-ai-reasoning-budget-help settings-ai-reasoning-budget-error'
            : 'settings-ai-reasoning-budget-help'
        }
        onChange={(event) => setPendingSetting(REASONING_BUDGET_SETTING_KEY, event.target.value)}
        onBlur={() => validateSetting(REASONING_BUDGET_SETTING_KEY)}
        disabled={!aiEnabled}
        fieldWidth="narrow"
        data-testid="settings-ai-reasoning-budget"
      />
      <SettingsCaption id="settings-ai-reasoning-budget-help">
        Optional token cap for thinking (1,024–131,072). Leave blank to use each level&apos;s
        default (1,024 / 4,096 / 8,192 / 16,384). Capped at a quarter of the context window.
      </SettingsCaption>
      {budgetError !== null && (
        <SettingsCaption
          id="settings-ai-reasoning-budget-error"
          tone="error"
          data-testid="settings-ai-reasoning-budget-error"
        >
          {budgetError}
        </SettingsCaption>
      )}
    </div>
  )
}

export function AiGenerationSection({ aiEnabled }: { aiEnabled: boolean }) {
  const reasoningLevel = resolveReasoningLevel(useSettingValue(REASONING_LEVEL_SETTING_KEY))
  return (
    <SettingsSection title="Generation" description="Control how the AI generates responses.">
      <NumericSettingGrid fields={GENERATION_FIELDS} disabled={!aiEnabled} />
      <div className="mt-2">
        <span id="settings-ai-reasoning-level-label" className={SETTINGS_MUTED_FIELD_LABEL}>
          Reasoning
        </span>
        <Dropdown
          id="settings-ai-reasoning-level"
          labelledBy="settings-ai-reasoning-level-label"
          options={REASONING_LEVEL_OPTIONS}
          value={reasoningLevel}
          onChange={(value) => setPendingSetting(REASONING_LEVEL_SETTING_KEY, value)}
          disabled={!aiEnabled}
          data-testid="settings-ai-reasoning-level"
        />
        <SettingsCaption id="settings-ai-reasoning-level-help">
          How much the model thinks before it answers. Higher is slower. Some models ignore this.
          Each chat can override it.
        </SettingsCaption>
      </div>
      <ThinkingBudgetField aiEnabled={aiEnabled} />
    </SettingsSection>
  )
}

export function AiRetrievalSection({ aiEnabled }: { aiEnabled: boolean }) {
  return (
    <SettingsSection
      title="AI retrieval"
      description="Control how the optional schema index ranks semantic schema search. Direct schema search and table inspection work without embeddings."
    >
      <NumericSettingGrid fields={RANKING_FIELDS} disabled={!aiEnabled} />
      <NumericSettingGrid fields={GRAPH_FIELDS} disabled={!aiEnabled} />
    </SettingsSection>
  )
}

export function AiMemorySection({ aiEnabled }: { aiEnabled: boolean }) {
  const rememberScope = resolveRememberScope(useSettingValue('ai.rememberScope'))
  return (
    <SettingsSection title="Memory" description="Choose which scope /remember saves to by default.">
      <div>
        <span id="settings-ai-remember-scope-label" className={SETTINGS_MUTED_FIELD_LABEL}>
          Default /remember scope
        </span>
        <Dropdown
          id="settings-ai-remember-scope"
          labelledBy="settings-ai-remember-scope-label"
          options={REMEMBER_SCOPE_OPTIONS}
          value={rememberScope}
          onChange={(value) => setPendingSetting('ai.rememberScope', value)}
          disabled={!aiEnabled}
          data-testid="settings-ai-remember-scope"
        />
      </div>
    </SettingsSection>
  )
}
