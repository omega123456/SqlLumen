import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { requireDefined } from '../../helpers/assertion-utils'
import { useSessionRestoreStore } from '../../../stores/session-restore-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { TEST_DATABASE } from '../../helpers/test-constants'
import {
  PROFILE_ONE_ID,
  RESTORED_SESSION_ONE_ID,
  overrideSavedState,
  savedSessionState,
  setUpSessionRestoreTest,
  cleanUpSessionRestoreTest,
} from './test-helpers'

beforeEach(() => {
  setUpSessionRestoreTest()
})
afterEach(() => {
  cleanUpSessionRestoreTest()
})

describe('useSessionRestoreStore — restoreSession for non-query tab types', () => {
  it('restores schema-info tabs', async () => {
    overrideSavedState(
      savedSessionState([
        {
          profileId: 'profile-1',
          activeTabIndex: 0,
          tabs: [
            {
              type: 'schema-info',
              tabId: 'old-si-1',
              databaseName: TEST_DATABASE,
              objectName: 'orders',
              objectType: 'table',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection['session-profile-1'] ?? []
    const schemaTab = requireDefined(
      tabs.find((tab) => tab.type === 'schema-info'),
      'schemaTab'
    )
    expect(schemaTab.databaseName).toBe(TEST_DATABASE)
    expect(schemaTab.objectName).toBe('orders')
  })

  it('restores history tabs', async () => {
    overrideSavedState(
      savedSessionState([
        {
          profileId: 'profile-1',
          activeTabIndex: 0,
          tabs: [
            {
              type: 'history',
              tabId: 'old-hf-1',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection['session-profile-1'] ?? []
    const hfTab = tabs.find((tab) => tab.type === 'history')
    expect(hfTab).toBeDefined()
  })

  it('restores mixed tab types and sets correct active tab', async () => {
    overrideSavedState(
      savedSessionState([
        {
          profileId: 'profile-1',
          activeTabIndex: 1,
          tabs: [
            {
              type: 'query-editor',
              tabId: 'old-qe-1',
              sql: 'SELECT 1',
              label: 'Query 1',
            },
            {
              type: 'table-data',
              tabId: 'old-td-1',
              databaseName: TEST_DATABASE,
              tableName: 'products',
            },
            {
              type: 'schema-info',
              tabId: 'old-si-1',
              databaseName: TEST_DATABASE,
              objectName: 'orders',
              objectType: 'view',
            },
            {
              type: 'history',
              tabId: 'old-hf-1',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection[RESTORED_SESSION_ONE_ID] ?? []
    const tableDataTabs = tabs.filter((tab) => tab.type === 'table-data')
    expect(tabs.map((tab) => tab.type)).toEqual([
      'query-editor',
      'table-data',
      'schema-info',
      'history',
      'processlist',
    ])

    const activeTabId =
      useWorkspaceStore.getState().activeTabByConnection[RESTORED_SESSION_ONE_ID] ?? null
    expect(activeTabId).toBe(tableDataTabs[0].id)
  })

  it('restores renamed query labels and restored tab order', async () => {
    overrideSavedState(
      savedSessionState([
        {
          profileId: PROFILE_ONE_ID,
          activeTabIndex: 1,
          tabs: [
            {
              type: 'query-editor',
              tabId: 'old-q2',
              sql: 'SELECT 2',
              label: 'Renamed Q2',
            },
            {
              type: 'query-editor',
              tabId: 'old-q1',
              sql: 'SELECT 1',
              label: 'Q1',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection[RESTORED_SESSION_ONE_ID] ?? []
    const queryTabs = tabs.filter((tab) => tab.type === 'query-editor')
    expect(queryTabs.map((tab) => tab.label)).toEqual(['Renamed Q2', 'Q1'])
    const activeTabId = useWorkspaceStore.getState().activeTabByConnection[RESTORED_SESSION_ONE_ID]
    expect(activeTabId).toBe(queryTabs[1].id)
  })
})
