import { useEffect } from 'react'
import { useSchemaIndexStore, type ConnectionIndexState } from '../../../stores/schema-index-store'
import { describeBuildingState, type ModelFetch } from './ai-settings-model'

export function useIndexSummary() {
  const indexes = useSchemaIndexStore((state) => state.connections)
  const building = useBuildingConnections()
  if (building.length) return describeBuildingState(building)
  const states = Object.values(indexes)
  if (states.some((index) => index.status === 'error')) return 'Schema index error'
  if (states.some((index) => index.status === 'stale')) return 'Schema index out of date'
  if (states.some((index) => index.status === 'not_configured'))
    return 'Schema index not configured'
  const ready = states.length > 0 && states.every((index) => index.status === 'ready')
  return ready ? 'Schema index ready' : 'Schema index not built'
}

export function useBuildingConnections(): ConnectionIndexState[] {
  const connections = useSchemaIndexStore((state) => state.connections)
  return Object.values(connections).filter((indexState) => indexState.status === 'building')
}

export function useModelFetchOnEndpoint(modelFetch: ModelFetch, isFetchEnabled: boolean): void {
  const fetchModels = modelFetch.fetch
  const resetModels = modelFetch.reset
  useEffect(() => {
    if (!isFetchEnabled) {
      resetModels()
      return
    }
    fetchModels()
  }, [isFetchEnabled, fetchModels, resetModels])
}
