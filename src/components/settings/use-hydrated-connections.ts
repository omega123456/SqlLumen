import { useEffect } from 'react'
import { useConnectionStore } from '../../stores/connection-store'

export function useHydratedConnections() {
  const savedConnections = useConnectionStore((state) => state.savedConnections)
  const connectionGroups = useConnectionStore((state) => state.connectionGroups)
  const fetchSavedConnections = useConnectionStore((state) => state.fetchSavedConnections)
  useEffect(() => {
    const hasNoConnectionData = savedConnections.length === 0 && connectionGroups.length === 0
    if (hasNoConnectionData) {
      void fetchSavedConnections()
    }
  }, [savedConnections.length, connectionGroups.length, fetchSavedConnections])
  return { savedConnections, connectionGroups }
}
