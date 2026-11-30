import { act, render } from '@testing-library/react'
import { vi } from 'vitest'
import { ProcessListToolbar } from '../../../../components/processlist/ProcessListToolbar'
import { useProcessListStore } from '../../../../stores/processlist-store'
import { useConnectionStore } from '../../../../stores/connection-store'
import { makeActiveConnection, makeSavedConnection } from '../../../helpers/connection-test-utils'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import { ipc } from '../../../ipc-mock'
import {
  DEFAULT_TOOLBAR_REFRESH_INTERVAL_MS,
  PRIMARY_PROCESS_ROW,
} from './ProcessListToolbar.fixtures'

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
        [TEST_CONNECTION_ID]: [PRIMARY_PROCESS_ROW],
      },
      lastRefreshedAtByConnection: { [TEST_CONNECTION_ID]: Date.now() },
      selectedIdsByConnection: {},
      refreshIntervalMsByConnection: { [TEST_CONNECTION_ID]: DEFAULT_TOOLBAR_REFRESH_INTERVAL_MS },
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
