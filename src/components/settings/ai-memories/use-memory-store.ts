import { useCallback, useEffect, useState } from 'react'
import { listen } from '@tauri-apps/api/event'
import { MEMORIES_CHANGED_EVENT } from '../../../lib/ai-memory-commands'
import { logFrontend } from '../../../lib/app-log-commands'
import { hasTauriApis } from '../../../lib/tauri-env'
import { useHydratedConnections } from '../use-hydrated-connections'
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

  useEffect(() => {
    if (!hasTauriApis()) return
    let active = true
    let unlisten: (() => void) | null = null
    listen(MEMORIES_CHANGED_EVENT, () => {
      if (active) void loadMemories()
    })
      .then((stop) => {
        if (!active) {
          stop()
          return
        }
        unlisten = stop
      })
      .catch((error: unknown) => {
        logFrontend(
          'warn',
          `[AiMemoriesSettings] Listening for memory changes failed: ${String(error)}`
        )
      })
    return () => {
      active = false
      if (unlisten) unlisten()
    }
  }, [loadMemories])

  return { savedConnections, connectionGroups, memories, loading, loadMemories }
}
