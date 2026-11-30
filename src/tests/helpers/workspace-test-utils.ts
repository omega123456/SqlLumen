import {
  useWorkspaceStore,
  _resetTabIdCounter,
  _resetQueryTabCounter,
} from '../../stores/workspace-store'
import { useConnectionStore } from '../../stores/connection-store'
import type { WorkspaceTab } from '../../types/schema'
import { requireDefined } from './assertion-utils'
import { TEST_CONNECTION_ID } from './test-constants'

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

export function requireActiveTabId(connectionId = TEST_CONNECTION_ID): string {
  return requireDefined(
    useWorkspaceStore.getState().activeTabByConnection[connectionId],
    `activeTabByConnection[${connectionId}]`
  )
}

function isTabOfType<TType extends WorkspaceTab['type']>(
  tab: WorkspaceTab | undefined,
  expectedType: TType
): tab is Extract<WorkspaceTab, { type: TType }> {
  return tab?.type === expectedType
}

export function requireTabOfType<TType extends WorkspaceTab['type']>(
  tab: WorkspaceTab | undefined,
  expectedType: TType
): Extract<WorkspaceTab, { type: TType }> {
  if (!isTabOfType(tab, expectedType)) {
    throw new Error(`Expected workspace tab of type "${expectedType}", got "${tab?.type}"`)
  }
  return tab
}
