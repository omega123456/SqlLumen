import { describe, it, expect, vi, beforeEach } from 'vitest'
import { insertSqlIntoEditor } from '../../lib/query-tab-utils'
import { useWorkspaceStore } from '../../stores/workspace-store'
import { resetWorkspaceStore } from '../helpers/workspace-test-utils'
import { useQueryStore } from '../../stores/query-store'
import { TEST_CONNECTION_ID } from '../helpers/test-constants'

beforeEach(() => {
  resetWorkspaceStore()
  useQueryStore.setState({ tabs: {} })
  vi.clearAllMocks()
})

describe('insertSqlIntoEditor', () => {
  it('appends to the active query-editor tab when one exists', () => {
    // Create a query tab first
    insertSqlIntoEditor(TEST_CONNECTION_ID, 'SELECT 1', 'First')

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const firstTabId = tabs[0].id

    // Now insert again — should reuse the active tab and append
    insertSqlIntoEditor(TEST_CONNECTION_ID, 'SELECT 2', 'Second')

    const updatedTabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    expect(updatedTabs.map((tab) => tab.id)).toEqual([firstTabId])

    const queryTab = useQueryStore.getState().tabs[firstTabId]
    expect(queryTab?.content).toBe('SELECT 1\n\nSELECT 2')
  })

  it('does not prepend a blank line when the active tab is empty', () => {
    insertSqlIntoEditor(TEST_CONNECTION_ID, '', 'Empty')

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const tabId = tabs[0].id

    insertSqlIntoEditor(TEST_CONNECTION_ID, 'SELECT 1', 'Second')

    expect(useQueryStore.getState().tabs[tabId]?.content).toBe('SELECT 1')
  })

  it('uses default label "Query" when no label is provided', () => {
    insertSqlIntoEditor(TEST_CONNECTION_ID, 'SELECT 1')

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    expect(tabs.map((tab) => tab.label)).toEqual(['Query'])
  })
})
