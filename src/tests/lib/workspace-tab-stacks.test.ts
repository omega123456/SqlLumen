import { describe, expect, it } from 'vitest'
import {
  WORKSPACE_TAB_STACK_META,
  getWorkspaceStackActivationTarget,
  getWorkspaceStackKeyForTab,
  groupWorkspaceTabsByStack,
  isPinnedWorkspaceTab,
  isScopedTableDataTab,
  isScopedTableDataTabOf,
  isTabInStack,
} from '../../lib/workspace-tab-stacks'
import type { WorkspaceTab } from '../../types/schema'
import { TEST_CONNECTION_ID } from '../helpers/test-constants'

type MakeTabInput = Partial<WorkspaceTab> &
  Pick<WorkspaceTab, 'id' | 'type' | 'label' | 'connectionId'>

type TabFactory = (tab: MakeTabInput) => WorkspaceTab

const TAB_FACTORIES: Record<WorkspaceTab['type'], TabFactory> = {
  'query-editor': (tab) => ({
    id: tab.id,
    type: 'query-editor',
    label: tab.label,
    connectionId: tab.connectionId,
  }),
  'table-data': (tab) => ({
    id: tab.id,
    type: 'table-data',
    label: tab.label,
    connectionId: tab.connectionId,
    databaseName: 'db',
    objectName: tab.label,
    objectType: 'table',
    parentQueryTabId: 'parentQueryTabId' in tab ? tab.parentQueryTabId : undefined,
  }),
  'table-designer': (tab) => ({
    id: tab.id,
    type: 'table-designer',
    label: tab.label,
    connectionId: tab.connectionId,
    databaseName: 'db',
    objectName: tab.label,
    mode: 'alter',
  }),
  'schema-info': (tab) => ({
    id: tab.id,
    type: 'schema-info',
    label: tab.label,
    connectionId: tab.connectionId,
    databaseName: 'db',
    objectName: tab.label,
    objectType: 'table',
  }),
  'object-editor': (tab) => ({
    id: tab.id,
    type: 'object-editor',
    label: tab.label,
    connectionId: tab.connectionId,
    databaseName: 'db',
    objectName: tab.label,
    objectType: 'procedure',
    mode: 'alter',
  }),
  history: (tab) => ({
    id: tab.id,
    type: 'history',
    label: tab.label,
    connectionId: tab.connectionId,
  }),
  processlist: (tab) => ({
    id: tab.id,
    type: 'processlist',
    label: tab.label,
    connectionId: tab.connectionId,
  }),
}

function makeTab(tab: MakeTabInput): WorkspaceTab {
  return TAB_FACTORIES[tab.type](tab)
}

describe('isScopedTableDataTab', () => {
  const scopedTab = makeTab({
    id: 'table-1',
    type: 'table-data',
    label: 'users',
    connectionId: TEST_CONNECTION_ID,
    parentQueryTabId: 'query-1',
  })
  const standaloneTab = makeTab({
    id: 'table-2',
    type: 'table-data',
    label: 'orders',
    connectionId: TEST_CONNECTION_ID,
  })
  const queryTab = makeTab({
    id: 'query-1',
    type: 'query-editor',
    label: 'Query',
    connectionId: TEST_CONNECTION_ID,
  })

  it('is true only for table-data tabs that belong to a query tab', () => {
    expect(isScopedTableDataTab(scopedTab)).toBe(true)
    expect(isScopedTableDataTab(standaloneTab)).toBe(false)
    expect(isScopedTableDataTab(queryTab)).toBe(false)
    expect(isScopedTableDataTab(undefined)).toBe(false)
  })

  it('matches the owning query tab', () => {
    expect(isScopedTableDataTabOf(scopedTab, 'query-1')).toBe(true)
    expect(isScopedTableDataTabOf(scopedTab, 'query-2')).toBe(false)
    expect(isScopedTableDataTabOf(standaloneTab, 'query-1')).toBe(false)
  })
})

describe('workspace-tab-stacks', () => {
  it('groups non-pinned tabs strictly by tab type and preserves member order', () => {
    const tabs = [
      makeTab({
        id: 'q1',
        type: 'query-editor',
        label: 'Query 1',
        connectionId: TEST_CONNECTION_ID,
      }),
      makeTab({ id: 'h1', type: 'history', label: 'History', connectionId: TEST_CONNECTION_ID }),
      makeTab({ id: 't1', type: 'table-data', label: 'users', connectionId: TEST_CONNECTION_ID }),
      makeTab({
        id: 'q2',
        type: 'query-editor',
        label: 'Query 2',
        connectionId: TEST_CONNECTION_ID,
      }),
      makeTab({ id: 's1', type: 'schema-info', label: 'orders', connectionId: TEST_CONNECTION_ID }),
      makeTab({ id: 'o1', type: 'object-editor', label: 'proc', connectionId: TEST_CONNECTION_ID }),
      makeTab({
        id: 'd1',
        type: 'table-designer',
        label: 'users',
        connectionId: TEST_CONNECTION_ID,
      }),
    ]

    expect(groupWorkspaceTabsByStack(tabs)).toEqual([
      { key: 'queries', tabs: [tabs[0], tabs[3]] },
      { key: 'tables', tabs: [tabs[2]] },
      { key: 'designers', tabs: [tabs[6]] },
      { key: 'schema', tabs: [tabs[4]] },
      { key: 'objects', tabs: [tabs[5]] },
    ])
  })

  it('excludes pinned tabs and hidden scoped table-data tabs from top-level stack membership', () => {
    const historyTab = makeTab({
      id: 'h1',
      type: 'history',
      label: 'History',
      connectionId: TEST_CONNECTION_ID,
    })
    const scopedTableTab = makeTab({
      id: 't1',
      type: 'table-data',
      label: 'users',
      connectionId: TEST_CONNECTION_ID,
      parentQueryTabId: 'q1',
    })

    expect(isPinnedWorkspaceTab(historyTab)).toBe(true)
    expect(getWorkspaceStackKeyForTab(historyTab)).toBeNull()
    expect(getWorkspaceStackKeyForTab(scopedTableTab, { hideScopedTableDataTabs: true })).toBeNull()
  })

  it('falls back to the first visible member when recency is missing or stale', () => {
    const queryTabs = [
      makeTab({
        id: 'q1',
        type: 'query-editor',
        label: 'Query 1',
        connectionId: TEST_CONNECTION_ID,
      }),
      makeTab({
        id: 'q2',
        type: 'query-editor',
        label: 'Query 2',
        connectionId: TEST_CONNECTION_ID,
      }),
    ]

    expect(
      getWorkspaceStackActivationTarget({ stackKey: 'queries', tabs: queryTabs, recentTabId: 'q2' })
        ?.id
    ).toBe('q2')
    expect(
      getWorkspaceStackActivationTarget({
        stackKey: 'queries',
        tabs: queryTabs,
        recentTabId: 'missing',
      })?.id
    ).toBe('q1')
    expect(
      getWorkspaceStackActivationTarget({ stackKey: 'queries', tabs: queryTabs, recentTabId: null })
        ?.id
    ).toBe('q1')
  })

  it('returns the most recent visible member for the requested stack', () => {
    const tabs = [
      makeTab({
        id: 'q1',
        type: 'query-editor',
        label: 'Query 1',
        connectionId: TEST_CONNECTION_ID,
      }),
      makeTab({ id: 't1', type: 'table-data', label: 'users', connectionId: TEST_CONNECTION_ID }),
      makeTab({
        id: 'q2',
        type: 'query-editor',
        label: 'Query 2',
        connectionId: TEST_CONNECTION_ID,
      }),
    ]

    expect(
      getWorkspaceStackActivationTarget({ stackKey: 'queries', tabs: tabs, recentTabId: 'q2' })?.id
    ).toBe('q2')
    expect(
      getWorkspaceStackActivationTarget({ stackKey: 'tables', tabs: tabs, recentTabId: 't1' })?.id
    ).toBe('t1')
  })

  it('defines a label for every tab group', () => {
    expect(WORKSPACE_TAB_STACK_META).toEqual({
      queries: {
        key: 'queries',
        label: 'Queries',
      },
      tables: {
        key: 'tables',
        label: 'Tables',
      },
      designers: {
        key: 'designers',
        label: 'Designers',
      },
      schema: {
        key: 'schema',
        label: 'Schema',
      },
      objects: {
        key: 'objects',
        label: 'Objects',
      },
    })
  })
})

describe('isTabInStack', () => {
  it('is true for the stack the tab resolves to', () => {
    const queryTab = makeTab({ id: 'q1', type: 'query-editor', label: 'Q', connectionId: 'c1' })
    expect(isTabInStack(queryTab, 'queries')).toBe(true)
    expect(isTabInStack(queryTab, 'tables')).toBe(false)
  })

  it('honours hidden scoped table-data tabs', () => {
    const scopedTab = makeTab({
      id: 't1',
      type: 'table-data',
      label: 'users',
      connectionId: 'c1',
      parentQueryTabId: 'q1',
    })
    expect(isTabInStack(scopedTab, 'tables')).toBe(true)
    expect(isTabInStack(scopedTab, 'tables', { hideScopedTableDataTabs: true })).toBe(false)
  })
})
