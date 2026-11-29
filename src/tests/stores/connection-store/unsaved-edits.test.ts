import { describe, it, expect, beforeEach } from 'vitest'
import { isConnectionOfProfile, useConnectionStore } from '../../../stores/connection-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { useQueryStore } from '../../../stores/query-store'
import { useTableDataStore } from '../../../stores/table-data-store'
import { useObjectEditorStore } from '../../../stores/object-editor-store'
import { makeTabState } from '../../helpers/query-test-utils'
import { makeTableDataTabState } from '../../helpers/table-data-test-utils'
import { TEST_DATABASE } from '../../helpers/test-constants'
import { makeActiveConnection, dirtyQueryResult, setUpConnectionStoreTest } from './test-helpers'

beforeEach(() => {
  setUpConnectionStoreTest()
})

describe('useConnectionStore — connectionsWithUnsavedEdits', () => {
  it('returns nothing when no edits are pending', () => {
    useConnectionStore.setState({
      activeConnections: {
        'session-1': makeActiveConnection('session-1', 'profile-1', 'A'),
      },
      activeConnectionOrder: ['session-1'],
      activeTabId: 'session-1',
    })
    useWorkspaceStore.getState().openQueryTab('session-1')

    expect(useConnectionStore.getState().connectionsWithUnsavedEdits()).toEqual([])
  })

  it('identifies a connection with a dirty query-result tab', () => {
    useConnectionStore.setState({
      activeConnections: {
        'session-1': makeActiveConnection('session-1', 'profile-1', 'A'),
      },
      activeConnectionOrder: ['session-1'],
      activeTabId: 'session-1',
    })
    const tabId = useWorkspaceStore.getState().openQueryTab('session-1')
    useQueryStore.setState({
      tabs: {
        [tabId]: makeTabState({
          content: 'SELECT 1',
          tabStatus: 'success',
          connectionId: 'session-1',
          results: [dirtyQueryResult('q1')],
        }),
      },
    })

    expect(useConnectionStore.getState().connectionsWithUnsavedEdits()).toEqual(['session-1'])
  })

  it('identifies a connection with a dirty table-data tab', () => {
    useConnectionStore.setState({
      activeConnections: {
        'session-1': makeActiveConnection('session-1', 'profile-1', 'A'),
      },
      activeConnectionOrder: ['session-1'],
      activeTabId: 'session-1',
    })
    const tabId = useWorkspaceStore.getState().restoreTableDataTab({
      type: 'table-data',
      label: 'users',
      connectionId: 'session-1',
      databaseName: TEST_DATABASE,
      objectName: 'users',
      objectType: 'table',
    })
    useTableDataStore.setState({
      tabs: {
        [tabId]: makeTableDataTabState({
          view: {
            edit: {
              rowIndex: 0,
              state: {
                rowKey: { id: 1 },
                originalValues: { name: 'Alice' },
                currentValues: { name: 'Bob' },
                modifiedColumns: new Set(['name']),
                isNewRow: false,
              },
            },
          },
        }),
      },
    })

    expect(useConnectionStore.getState().connectionsWithUnsavedEdits()).toEqual(['session-1'])
  })

  it('identifies a connection with a dirty object-editor tab', () => {
    useConnectionStore.setState({
      activeConnections: {
        'session-1': makeActiveConnection('session-1', 'profile-1', 'A'),
      },
      activeConnectionOrder: ['session-1'],
      activeTabId: 'session-1',
    })
    useWorkspaceStore.setState((state) => ({
      tabsByConnection: {
        ...state.tabsByConnection,
        'session-1': [
          {
            id: 'oe-tab-1',
            type: 'object-editor',
            label: 'my_view',
            connectionId: 'session-1',
            databaseName: TEST_DATABASE,
            objectName: 'my_view',
            objectType: 'view',
            mode: 'alter',
          },
        ],
      },
    }))
    useObjectEditorStore.setState({
      tabs: {
        'oe-tab-1': {
          connectionId: 'session-1',
          database: TEST_DATABASE,
          objectName: 'my_view',
          objectType: 'view',
          mode: 'alter',
          content: 'SELECT 2',
          originalContent: 'SELECT 1',
          isLoading: false,
          isSaving: false,
          error: null,
          pendingNavigationAction: null,
          savedObjectName: null,
        },
      },
    })

    expect(useConnectionStore.getState().connectionsWithUnsavedEdits()).toEqual(['session-1'])
  })
})

describe('isConnectionOfProfile', () => {
  it('matches a session to the profile it was opened from', () => {
    const connection = makeActiveConnection('session-1', 'profile-1', 'Local')
    expect(isConnectionOfProfile(connection, 'profile-1')).toBe(true)
    expect(isConnectionOfProfile(connection, 'profile-2')).toBe(false)
  })
})
