import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { requireDefined } from '../../helpers/assertion-utils'
import { resetSettingsStore, settingsWith } from '../../helpers/settings-test-utils'
import { useSessionRestoreStore } from '../../../stores/session-restore-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { useQueryStore } from '../../../stores/query-store'
import { TEST_DATABASE } from '../../helpers/test-constants'
import {
  TABLE_TABS_IN_BOTTOM_PANEL_KEY,
  RESTORED_SESSION_ONE_ID,
  overrideSavedState,
  savedSessionState,
  setUpSessionRestoreTest,
  cleanUpSessionRestoreTest,
} from './test-helpers'
import { SAME_TABLE_SCOPED_TABS_CONNECTIONS } from './session-restore-store.fixtures'

beforeEach(() => {
  setUpSessionRestoreTest()
})
afterEach(() => {
  cleanUpSessionRestoreTest()
})

describe('useSessionRestoreStore — restoreSession for non-query tab types', () => {
  it('restores table-data tabs', async () => {
    overrideSavedState(
      savedSessionState([
        {
          profileId: 'profile-1',
          activeTabIndex: 0,
          tabs: [
            {
              type: 'table-data',
              tabId: 'old-td-1',
              databaseName: TEST_DATABASE,
              tableName: 'users',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection['session-profile-1'] ?? []
    const tableDataTab = requireDefined(
      tabs.find((tab) => tab.type === 'table-data'),
      'tableDataTab'
    )
    expect(tableDataTab.databaseName).toBe(TEST_DATABASE)
    expect(tableDataTab.objectName).toBe('users')
    expect(tableDataTab.objectType).toBe('table')
  })

  it('restores scoped table-data tabs under their restored parent query tab', async () => {
    resetSettingsStore(settingsWith({ [TABLE_TABS_IN_BOTTOM_PANEL_KEY]: 'true' }))

    overrideSavedState(
      savedSessionState([
        {
          profileId: 'profile-1',
          activeTabIndex: 0,
          tabs: [
            {
              type: 'query-editor',
              tabId: 'old-query-1',
              sql: 'SELECT 1',
              label: 'Query 1',
              activeBottomPanelTableTabId: 'old-table-1',
            },
            {
              type: 'table-data',
              tabId: 'old-table-1',
              databaseName: TEST_DATABASE,
              tableName: 'users',
              parentQueryTabId: 'old-query-1',
              objectType: 'view',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection['session-profile-1'] ?? []
    const queryTab = requireDefined(
      tabs.find((tab) => tab.type === 'query-editor'),
      'queryTab'
    )
    const tableTab = tabs.find((tab) => tab.type === 'table-data')

    expect(tableTab).toMatchObject({
      type: 'table-data',
      parentQueryTabId: queryTab.id,
      objectType: 'view',
    })
    expect(useWorkspaceStore.getState().activeTabByConnection['session-profile-1']).toBe(
      queryTab.id
    )
    expect(useQueryStore.getState().getTabState(queryTab.id).activeBottomPanelItem).toEqual({
      type: 'table-data',
      tabId: tableTab?.id,
    })
  })

  it('restores same-table scoped tabs independently under different query tabs', async () => {
    resetSettingsStore(settingsWith({ [TABLE_TABS_IN_BOTTOM_PANEL_KEY]: 'true' }))

    overrideSavedState(savedSessionState(SAME_TABLE_SCOPED_TABS_CONNECTIONS))

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection[RESTORED_SESSION_ONE_ID] ?? []
    const queryTabs = tabs.filter((tab) => tab.type === 'query-editor')
    const tableTabs = tabs.filter((tab) => tab.type === 'table-data')

    expect(queryTabs.map((tab) => tab.label)).toEqual(['Query 1', 'Query 2'])
    expect(
      tableTabs.map((tab) => ({
        type: tab.type,
        databaseName: tab.databaseName,
        objectName: tab.objectName,
        parentQueryTabId: tab.parentQueryTabId,
      }))
    ).toEqual(
      queryTabs.map((queryTab) => ({
        type: 'table-data',
        databaseName: TEST_DATABASE,
        objectName: 'users',
        parentQueryTabId: queryTab.id,
      }))
    )

    for (const queryTab of queryTabs) {
      const scopedChild = tableTabs.find((tab) => tab.parentQueryTabId === queryTab.id)
      expect(useQueryStore.getState().getTabState(queryTab.id).activeBottomPanelItem).toEqual({
        type: 'table-data',
        tabId: scopedChild?.id,
      })
    }
  })

  it('restores scoped table-data tabs as standalone when bottom-panel tabs are disabled', async () => {
    resetSettingsStore(settingsWith({ [TABLE_TABS_IN_BOTTOM_PANEL_KEY]: 'false' }))

    overrideSavedState(
      savedSessionState([
        {
          profileId: 'profile-1',
          activeTabIndex: 1,
          tabs: [
            {
              type: 'query-editor',
              tabId: 'old-query-1',
              sql: 'SELECT 1',
              label: 'Query 1',
              activeBottomPanelTableTabId: 'old-table-1',
            },
            {
              type: 'table-data',
              tabId: 'old-table-1',
              databaseName: TEST_DATABASE,
              tableName: 'users',
              parentQueryTabId: 'old-query-1',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection['session-profile-1'] ?? []
    const queryTab = requireDefined(
      tabs.find((tab) => tab.type === 'query-editor'),
      'queryTab'
    )
    const tableTab = tabs.find((tab) => tab.type === 'table-data')

    expect(tableTab).toMatchObject({
      type: 'table-data',
      parentQueryTabId: undefined,
    })
    expect(useWorkspaceStore.getState().activeTabByConnection['session-profile-1']).toBe(
      tableTab?.id
    )
    expect(useQueryStore.getState().getTabState(queryTab.id).activeBottomPanelItem).toEqual({
      type: 'result',
    })
  })

  it('deduplicates restored standalone and flattened scoped table-data tabs when bottom-panel tabs are disabled', async () => {
    const scopedTableTabIndex = 2
    resetSettingsStore(settingsWith({ [TABLE_TABS_IN_BOTTOM_PANEL_KEY]: 'false' }))

    overrideSavedState(
      savedSessionState([
        {
          profileId: 'profile-1',
          activeTabIndex: scopedTableTabIndex,
          tabs: [
            {
              type: 'query-editor',
              tabId: 'old-query-1',
              sql: 'SELECT 1',
              label: 'Query 1',
              activeBottomPanelTableTabId: 'old-table-scoped',
            },
            {
              type: 'table-data',
              tabId: 'old-table-standalone',
              databaseName: TEST_DATABASE,
              tableName: 'users',
            },
            {
              type: 'table-data',
              tabId: 'old-table-scoped',
              databaseName: TEST_DATABASE,
              tableName: 'users',
              parentQueryTabId: 'old-query-1',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tabs = useWorkspaceStore.getState().tabsByConnection[RESTORED_SESSION_ONE_ID] ?? []
    const tableTabs = tabs.filter((tab) => tab.type === 'table-data')

    expect(tableTabs).toEqual([
      expect.objectContaining({
        type: 'table-data',
        parentQueryTabId: undefined,
        databaseName: TEST_DATABASE,
        objectName: 'users',
      }),
    ])
    expect(useWorkspaceStore.getState().activeTabByConnection[RESTORED_SESSION_ONE_ID]).toBe(
      tableTabs[0].id
    )
  })

  it('restores scoped table-data tabs as standalone when the parent query tab is missing', async () => {
    overrideSavedState(
      savedSessionState([
        {
          profileId: 'profile-1',
          activeTabIndex: 0,
          tabs: [
            {
              type: 'table-data',
              tabId: 'old-table-1',
              databaseName: TEST_DATABASE,
              tableName: 'users',
              parentQueryTabId: 'missing-query',
            },
          ],
        },
      ])
    )

    await useSessionRestoreStore.getState().restoreSession()

    const tableTab = useWorkspaceStore
      .getState()
      .tabsByConnection['session-profile-1']?.find((tab) => tab.type === 'table-data')
    expect(tableTab?.type).toBe('table-data')
    expect(tableTab?.parentQueryTabId).toBeUndefined()
  })
})
