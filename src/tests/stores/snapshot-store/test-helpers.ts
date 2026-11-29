import { vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import {
  makeActiveConnection,
  makeSavedConnection,
  resetConnectionStore,
} from '../../helpers/connection-test-utils'
import { resetSettingsStore } from '../../helpers/settings-test-utils'
import { _resetSnapshotSchedulerForTests, useSnapshotStore } from '../../../stores/snapshot-store'
import { useConnectionStore } from '../../../stores/connection-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { useSessionRestoreStore } from '../../../stores/session-restore-store'
import { useToastStore } from '../../../stores/toast-store'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import type { WorkspaceTab } from '../../../types/schema'
import { TEST_DATABASE } from '../../helpers/test-constants'
import {
  EXPECTED_MANUAL_SNAPSHOT_METADATA,
  PROD_PROFILE_ID,
  PROD_SESSION_ID,
  STAGING_PROFILE_ID,
  STAGING_SESSION_ID,
} from './snapshot-store.fixtures'

export const restoreFromStateMock = vi.fn(async (_state: unknown) => {})

export const SNAPSHOT_FREQUENCY_KEY = 'snapshots.frequency'

export const SNAPSHOT_KEEP_KEY = 'snapshots.keep'

export const SNAPSHOT_LAST_PERIODIC_AT_KEY = 'snapshots.lastPeriodicAt'

export const DEFAULT_KEEP_SETTING = '10'

export const CUSTOM_KEEP_SETTING = String(EXPECTED_MANUAL_SNAPSHOT_METADATA.keep)

export const CREATED_SNAPSHOT_ID = 7

export const BEFORE_RESTORE_SNAPSHOT_ID = 99

export const TARGET_SNAPSHOT_ID = 5

export const SELECTED_SNAPSHOT_ID = 3

export const OTHER_SELECTED_SNAPSHOT_ID = 9

export const TWO_SCHEDULER_INTERVALS = 2

export const YESTERDAY_OFFSET_HOURS = 25

export const LAST_WEEK_OFFSET_DAYS = 8

export const DAILY_CHECK_TIMESTAMP = '2026-06-06T14:15:16Z'

export const WEEKLY_CHECK_TIMESTAMP = '2026-06-10T09:30:45Z'

export const SERVER_VERSION = '8.0.0'

export function seedSnapshotSettings(frequency = 'daily', keep = DEFAULT_KEEP_SETTING): void {
  resetSettingsStore({ [SNAPSHOT_FREQUENCY_KEY]: frequency, [SNAPSHOT_KEEP_KEY]: keep })
}

export function queryTab(connectionId: string, id: string): WorkspaceTab {
  return { id: id, type: 'query-editor', label: 'Query', connectionId: connectionId }
}

export function seedSession(): void {
  const prod = makeSavedConnection({
    id: PROD_PROFILE_ID,
    name: 'ProdDB',
    defaultDatabase: TEST_DATABASE,
    color: null,
  })
  const staging = makeSavedConnection({
    id: STAGING_PROFILE_ID,
    name: 'Staging',
    defaultDatabase: TEST_DATABASE,
    color: null,
  })
  useConnectionStore.setState({
    activeConnections: {
      [PROD_SESSION_ID]: makeActiveConnection({
        id: PROD_SESSION_ID,
        profile: prod,
        serverVersion: SERVER_VERSION,
      }),
      [STAGING_SESSION_ID]: makeActiveConnection({
        id: STAGING_SESSION_ID,
        profile: staging,
        serverVersion: SERVER_VERSION,
      }),
    },
    activeConnectionOrder: [PROD_SESSION_ID, STAGING_SESSION_ID],
    activeTabId: PROD_SESSION_ID,
  })
  useWorkspaceStore.setState({
    tabsByConnection: {
      [PROD_SESSION_ID]: [
        queryTab(PROD_SESSION_ID, 't1'),
        queryTab(PROD_SESSION_ID, 't2'),
        {
          id: 't3',
          type: 'processlist',
          label: 'Processes',
          connectionId: PROD_SESSION_ID,
        },
      ],
      [STAGING_SESSION_ID]: [queryTab(STAGING_SESSION_ID, 't4')],
    },
  })
}

export function removeActiveConnection(sessionId: string): void {
  const state = useConnectionStore.getState()
  const activeConnections = { ...state.activeConnections }
  delete activeConnections[sessionId]
  useConnectionStore.setState({
    activeConnections: activeConnections,
    activeConnectionOrder: state.activeConnectionOrder.filter((id) => id !== sessionId),
    activeTabId: state.activeTabId === sessionId ? null : state.activeTabId,
  })
}

export function resetSnapshotStoreTestState(): void {
  restoreFromStateMock.mockReset()
  restoreFromStateMock.mockResolvedValue(undefined)
  useSessionRestoreStore.setState({
    ...useSessionRestoreStore.getInitialState(),
    restoreFromState: restoreFromStateMock,
  })
  useSnapshotStore.setState(useSnapshotStore.getInitialState(), true)
  resetConnectionStore()
  resetWorkspaceStore()
  seedSnapshotSettings('daily', DEFAULT_KEEP_SETTING)
  useToastStore.setState({ toasts: [] })

  ipc.override('log_frontend', () => undefined)
  _resetSnapshotSchedulerForTests()
}

export function restoreMocksAndTimers(): void {
  vi.restoreAllMocks()
  vi.useRealTimers()
}
