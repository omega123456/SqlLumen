import {
  useWorkspaceStore,
  _resetTabIdCounter,
  _resetQueryTabCounter,
} from '../../stores/workspace-store'
import { useConnectionStore } from '../../stores/connection-store'
import type { WorkspaceTab } from '../../types/schema'

export interface ResetWorkspaceStoreOptions {
  visibleConnectionSessionId?: string
  resetCounters?: boolean
}

export function resetWorkspaceStore(options: ResetWorkspaceStoreOptions = {}): void {
  const { visibleConnectionSessionId = '', resetCounters = true } = options

  useWorkspaceStore.setState({
    tabsByConnection: {},
    activeTabByConnection: {},
    visibleConnectionSessionId: visibleConnectionSessionId,
    stackRecencyByConnection: {},
    tabLastUsedAt: {},
    lastFocusedSurfaceByTab: {},
    blockingNavigationByTab: {},
    pendingCascadeClose: null,
  })

  if (resetCounters) {
    _resetTabIdCounter()
    _resetQueryTabCounter()
  }
}

export function seedVisibleConnection(visibleConnectionSessionId: string): void {
  useWorkspaceStore.setState({ visibleConnectionSessionId: visibleConnectionSessionId })
}

export function seedActiveWorkspaceTab(tab: WorkspaceTab): void {
  useConnectionStore.setState({ activeTabId: tab.connectionId })
  useWorkspaceStore.setState({
    tabsByConnection: { [tab.connectionId]: [tab] },
    activeTabByConnection: { [tab.connectionId]: tab.id },
    visibleConnectionSessionId: tab.connectionId,
  })
}
