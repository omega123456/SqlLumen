import { act, render } from '@testing-library/react'
import { vi } from 'vitest'
import { ProcessListToolbar } from '../../../../components/processlist/ProcessListToolbar'
import { useProcessListStore } from '../../../../stores/processlist-store'
import { useConnectionStore } from '../../../../stores/connection-store'
import { makeActiveConnection, makeSavedConnection } from '../../../helpers/connection-test-utils'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import { ipc } from '../../../ipc-mock'

export const PRIMARY_PROCESS_ID = 10
export const SECONDARY_PROCESS_ID = 11

export function resetProcessListToolbarState(): void {
  ipc.override('kill_queries', () => [])

  const connection = makeActiveConnection({
    id: TEST_CONNECTION_ID,
    profile: makeSavedConnection({ id: 'profile-1' }),
  })
  act(() => {
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: connection },
      activeTabId: TEST_CONNECTION_ID,
    })
  })

  act(() => {
    useProcessListStore.setState({
      rowsByConnection: {
        [TEST_CONNECTION_ID]: [
          {
            id: PRIMARY_PROCESS_ID,
            user: 'root',
            host: 'localhost',
            db: 'test',
            command: 'Query',
            time: 5,
            state: 'running',
            info: 'SELECT 1',
          },
        ],
      },
      lastRefreshedAtByConnection: { [TEST_CONNECTION_ID]: Date.now() },
      selectedIdsByConnection: {},
      refreshIntervalMsByConnection: { [TEST_CONNECTION_ID]: 5000 },
      excludeIdleConnectionsByConnection: {},
      isConfirmDialogOpenByConnection: {},
      isSummaryDialogOpenByConnection: {},
      sortColumnByConnection: {},
      lastErrorToastAtByConnection: {},
      fetchErrorByConnection: {},
      isFetchingByConnection: {},
      fetchGenerationByConnection: {},
      hasFetchedByConnection: {},
    })
  })
}

export function renderProcessListToolbar(onRefresh = vi.fn()) {
  return render(
    <ProcessListToolbar
      connectionId={TEST_CONNECTION_ID}
      sessionId={TEST_CONNECTION_ID}
      onRefresh={onRefresh}
    />
  )
}
