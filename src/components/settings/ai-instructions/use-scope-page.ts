import { useState } from 'react'
import { useConnectionStore } from '../../../stores/connection-store'
import type { SavedConnection } from '../../../types/connection'
import { useHydratedConnections } from '../use-hydrated-connections'
import { scopeTargets, type ScopeTarget } from './scope-targets'

function firstActiveProfileId(): string | null {
  const active = Object.values(useConnectionStore.getState().activeConnections)
  return active[0]?.profile.id ?? null
}

function resolveSelected(
  connections: readonly SavedConnection[],
  chosenId: string | null
): SavedConnection | null {
  const preferredId = chosenId ?? firstActiveProfileId()
  const preferred = connections.find((connection) => connection.id === preferredId)
  return preferred ?? connections[0] ?? null
}

export interface ScopePage {
  savedConnections: SavedConnection[]
  connectionGroups: ReturnType<typeof useHydratedConnections>['connectionGroups']
  selected: SavedConnection | null
  select: (connectionId: string) => void
  targets: ScopeTarget[]
}

export function useScopePage(): ScopePage {
  const { savedConnections, connectionGroups } = useHydratedConnections()
  const [chosenId, setChosenId] = useState<string | null>(null)
  const selected = resolveSelected(savedConnections, chosenId)
  const targets = scopeTargets({
    connection: selected,
    groups: connectionGroups,
    connections: savedConnections,
  })
  return {
    savedConnections: savedConnections,
    connectionGroups: connectionGroups,
    selected: selected,
    select: setChosenId,
    targets: targets,
  }
}
