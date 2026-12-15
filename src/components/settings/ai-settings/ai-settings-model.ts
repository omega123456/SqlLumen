import { useSettingsStore } from '../../../stores/settings-store'
import { useSchemaIndexStore, type ConnectionIndexState } from '../../../stores/schema-index-store'
import type { useFetchModels } from '../../../hooks/useFetchModels'

export const REMEMBER_SCOPE_OPTIONS = [
  { value: 'connection', label: 'Connection' },
  { value: 'group', label: 'Group' },
  { value: 'global', label: 'Global' },
  { value: 'ask', label: 'Always ask' },
]

const DEFAULT_REMEMBER_SCOPE = 'connection'
export const DEFAULT_ENDPOINT_PLACEHOLDER = 'http://localhost:11434/v1'
export type ModelFetch = ReturnType<typeof useFetchModels>
export type FetchedModel = ModelFetch['models'][number]

export function resolveRememberScope(rememberScopeRaw: string): string {
  const isKnownScope = REMEMBER_SCOPE_OPTIONS.some((option) => option.value === rememberScopeRaw)
  if (isKnownScope) return rememberScopeRaw
  return DEFAULT_REMEMBER_SCOPE
}

function connectionCountLabel(count: number): string {
  if (count === 1) return '1 connection'
  return `${count} connections`
}

export function describeBuildingState(buildingConnections: ConnectionIndexState[]): string {
  const countLabel = connectionCountLabel(buildingConnections.length)
  const first = buildingConnections[0]
  const hasTableTotals = first.tablesTotal > 0
  const isFinalizingTables = first.phase === 'finalizing' && hasTableTotals
  if (isFinalizingTables) {
    return `Finalizing ${first.tablesDone}/${first.tablesTotal} steps (${countLabel})...`
  }
  const isEmbeddingTables = first.phase === 'embedding' && hasTableTotals
  if (isEmbeddingTables) {
    return `Indexing ${first.tablesDone}/${first.tablesTotal} tables (${countLabel})...`
  }
  const isReadingTables = first.phase === 'loading_schema' && first.tablesDone > 0
  if (isReadingTables) {
    return `Reading schema (${first.tablesDone} tables, ${countLabel})...`
  }
  return `Reading schema (${countLabel})...`
}

export function isChatModel(model: FetchedModel): boolean {
  return model.category === 'chat' || !model.category
}

function isEmbeddingOrUncategorisedModel(model: FetchedModel): boolean {
  return model.category === 'embedding' || !model.category
}

export function resolveModelCategories(
  chatFetch: ModelFetch,
  embeddingFetch: ModelFetch,
  separate: boolean
) {
  const chatModels = chatFetch.models.filter(isChatModel)
  const embeddingModels = separate
    ? embeddingFetch.models.filter(isEmbeddingOrUncategorisedModel)
    : chatFetch.models.filter((model) => model.category === 'embedding')
  return { chatModels, embeddingModels }
}

export function setPendingSetting(settingKey: string, value: string): void {
  useSettingsStore.getState().setPendingChange(settingKey, value)
}

export async function forceReindexAllSessions(): Promise<void> {
  const store = useSchemaIndexStore.getState()
  const sessionIds = Object.keys(store.sessionToProfile)
  await Promise.all(sessionIds.map((sessionId) => store.forceRebuild(sessionId)))
}
