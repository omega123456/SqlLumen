import {
  useQueryStore,
  type ResultPatch,
  type SingleResultState,
} from '../../../stores/query-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { patchResult } from '../../helpers/query-store-fixtures'

export const EXPIRED_TAB_ID = 'tab-expired-test'
export const EXPIRED_CONN_ID = 'conn-expired-test'

export function resultSummary(result: SingleResultState) {
  return { queryId: result.view.slot.queryId, resultStatus: result.resultStatus }
}

export function registerQueryTab(connectionId: string, tabId: string): void {
  useWorkspaceStore.setState({
    tabsByConnection: {
      [connectionId]: [
        { id: tabId, type: 'query-editor', label: 'Query', connectionId: connectionId },
      ],
    },
    activeTabByConnection: { [connectionId]: tabId },
  })
}

export function seedSuccessTab(tabId: string, sql: string, patch: ResultPatch = {}): void {
  useQueryStore.getState().setContent(tabId, sql)
  patchResult(tabId, {
    lastExecutedSql: sql,
    resultStatus: 'success' as const,
    ...patch,
  })
  useQueryStore.setState((prev) => ({
    tabs: {
      ...prev.tabs,
      [tabId]: {
        ...prev.tabs[tabId],
        tabStatus: 'success' as const,
      },
    },
  }))
}

export function seedRunningTab(
  tabId: string,
  extra: Partial<{ isCancelling: boolean; wasCancelled: boolean }> = {}
): void {
  useQueryStore.getState().setContent(tabId, 'SELECT 1')
  useQueryStore.setState((prev) => ({
    tabs: {
      ...prev.tabs,
      [tabId]: {
        ...prev.tabs[tabId],
        tabStatus: 'running' as const,
        ...extra,
      },
    },
  }))
}
