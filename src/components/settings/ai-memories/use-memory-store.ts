import { useCallback, useEffect, useState } from 'react'
import { useHydratedConnections } from '../use-hydrated-connections'
import { logFrontend } from '../../../lib/app-log-commands'
import { EMPTY_MEMORY_STORE, loadAllMemories, type MemoryStore } from './memory-store'

export function useMemoryStore() {
  const { savedConnections, connectionGroups } = useHydratedConnections()
  const [memories, setMemories] = useState<MemoryStore>(EMPTY_MEMORY_STORE)
  const [loading, setLoading] = useState(true)

  const loadMemories = useCallback(async () => {
    try {
      setMemories(await loadAllMemories(connectionGroups, savedConnections))
    } catch (error) {
      logFrontend('error', `[AiMemoriesSettings] Failed to load memories: ${String(error)}`)
    } finally {
      setLoading(false)
    }
  }, [savedConnections, connectionGroups])

  useEffect(() => {
    void loadMemories()
  }, [loadMemories])

  return { savedConnections, connectionGroups, memories, loading, loadMemories }
}
