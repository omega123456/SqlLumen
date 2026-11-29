import { beforeEach } from 'vitest'
import { act } from '@testing-library/react'
import { ipc } from '../../ipc-mock'
import { useQueryStore } from '../../../stores/query-store'
import { useToastStore } from '../../../stores/toast-store'
import { makeTabState } from '../../helpers/query-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import { FLUSH_MICROTASK_TICKS, PEOPLE_COLUMNS, PEOPLE_ROWS } from './edit.fixtures'

export interface PendingViewRequest {
  args: Record<string, unknown>
  resolve: (value: unknown) => void
  reject: (error: Error) => void
}

export function deferSetResultView(): PendingViewRequest[] {
  const pending: PendingViewRequest[] = []
  ipc.overridePayload(
    'set_result_view',
    (args) =>
      new Promise((resolve, reject) => {
        pending.push({ args: args ?? {}, resolve: resolve, reject: reject })
      })
  )
  return pending
}

export function firstQueryResult(tabId = TEST_TAB_ID) {
  return useQueryStore.getState().tabs[tabId].results[0]
}

export async function flushViewMicrotasks(): Promise<void> {
  for (let tick = 0; tick < FLUSH_MICROTASK_TICKS; tick++) await Promise.resolve()
}

export function registerPeopleViewSetup(): void {
  beforeEach(() => {
    useToastStore.setState({ toasts: [] })
    act(() => {
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: makeTabState({
            connectionId: TEST_CONNECTION_ID,
            status: 'success',
            view: {
              slot: { columns: PEOPLE_COLUMNS, queryId: 'q-1', viewVersion: 1 },
              selection: { rowIndex: 1 },
            },
            rows: PEOPLE_ROWS,
            lastExecutedSql: 'SELECT * FROM people',
            checkedRowIndices: [0],
          }),
        },
      })
    })
  })
}
