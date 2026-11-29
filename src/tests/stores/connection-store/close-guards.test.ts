import { resultWith } from '../../helpers/query-store-fixtures'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useConnectionStore } from '../../../stores/connection-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { useQueryStore, querySurfaceRef } from '../../../stores/query-store'
import { makeTabState } from '../../helpers/query-test-utils'
import { makeActiveConnection, dirtyQueryResult, setUpConnectionStoreTest } from './test-helpers'

beforeEach(() => {
  setUpConnectionStoreTest()
})

describe('useConnectionStore — closeConnection guard for dirty non-active query results', () => {
  function setupActiveConnection() {
    useConnectionStore.setState({
      activeConnections: {
        'session-1': makeActiveConnection('session-1', 'profile-1', 'Test connection'),
      },
      activeTabId: 'session-1',
    })
  }

  it('prompts the user when a query tab has dirty non-active result', async () => {
    setupActiveConnection()

    const tabId = useWorkspaceStore.getState().openQueryTab('session-1')

    useQueryStore.setState({
      tabs: {
        [tabId]: makeTabState({
          content: 'SELECT 1; SELECT 2',
          tabStatus: 'success',
          connectionId: 'session-1',
          results: [
            resultWith({
              resultStatus: 'success',
              view: { slot: { queryId: 'q1' } },
            }),
            dirtyQueryResult('q2'),
          ],
        }),
      },
    })

    // Mock confirm to reject
    const confirmSpy = vi.spyOn(globalThis, 'confirm').mockReturnValue(false)

    await useConnectionStore.getState().closeConnection('session-1')

    // Connection should NOT have been closed
    expect(useConnectionStore.getState().activeConnections['session-1']).toBeDefined()
    expect(confirmSpy).toHaveBeenCalledWith(
      expect.stringContaining('unsaved changes in non-active query results')
    )

    confirmSpy.mockRestore()
  })

  it('proceeds with close when user confirms dirty non-active result prompt', async () => {
    setupActiveConnection()

    const tabId = useWorkspaceStore.getState().openQueryTab('session-1')

    useQueryStore.setState({
      tabs: {
        [tabId]: makeTabState({
          content: 'SELECT 1; SELECT 2',
          tabStatus: 'success',
          connectionId: 'session-1',
          results: [
            resultWith({
              resultStatus: 'success',
              view: { slot: { queryId: 'q1' } },
            }),
            dirtyQueryResult('q2'),
          ],
        }),
      },
    })

    // Mock confirm to accept
    const confirmSpy = vi.spyOn(globalThis, 'confirm').mockReturnValue(true)

    await useConnectionStore.getState().closeConnection('session-1')

    // Connection should have been closed
    expect(useConnectionStore.getState().activeConnections['session-1']).toBeUndefined()
    expect(confirmSpy).toHaveBeenCalled()

    confirmSpy.mockRestore()
  })

  it('does not prompt when only the active result is dirty (saves it instead)', async () => {
    setupActiveConnection()

    const tabId = useWorkspaceStore.getState().openQueryTab('session-1')

    // Set up query store with dirty ACTIVE result with no actual modifications
    // (empty modifiedColumns means save is a no-op)
    useQueryStore.setState({
      tabs: {
        [tabId]: makeTabState({
          content: 'SELECT 1',
          tabStatus: 'success',
          connectionId: 'session-1',
          results: [
            resultWith({
              resultStatus: 'success',
              view: {
                slot: { queryId: 'q1', connectionId: 'session-1' },
                edit: {
                  state: {
                    rowKey: { id: 1 },
                    originalValues: { name: 'Alice' },
                    currentValues: { name: 'Alice' },
                    modifiedColumns: new Set<string>(),
                    isNewRow: false,
                  },
                  rowIndex: 0,
                },
              },
            }),
          ],
        }),
      },
    })

    // No confirm needed
    const confirmSpy = vi.spyOn(globalThis, 'confirm')

    await useConnectionStore.getState().closeConnection('session-1')

    // Connection should have been closed (save succeeded — no modifications)
    expect(useConnectionStore.getState().activeConnections['session-1']).toBeUndefined()
    // confirm should NOT have been called
    expect(confirmSpy).not.toHaveBeenCalled()

    confirmSpy.mockRestore()
  })

  it('saves active dirty result even when non-active dirty results also exist', async () => {
    setupActiveConnection()

    const tabId = useWorkspaceStore.getState().openQueryTab('session-1')

    // Both active (index 0) and non-active (index 1) are dirty
    useQueryStore.setState({
      tabs: {
        [tabId]: makeTabState({
          content: 'SELECT 1; SELECT 2',
          tabStatus: 'success',
          connectionId: 'session-1',
          results: [
            resultWith({
              resultStatus: 'success',
              view: {
                slot: { queryId: 'q1', connectionId: 'session-1' },
                editTarget: { tableName: 'users' },
                edit: {
                  state: {
                    rowKey: { id: 1 },
                    originalValues: { name: 'Alice' },
                    currentValues: { name: 'Modified' },
                    modifiedColumns: new Set(['name']),
                    isNewRow: false,
                  },
                  rowIndex: 0,
                },
              },
            }),
            resultWith({
              resultStatus: 'success',
              view: {
                slot: { queryId: 'q2' },
                edit: {
                  state: {
                    rowKey: { id: 2 },
                    originalValues: { email: 'a@b.com' },
                    currentValues: { email: 'x@y.com' },
                    modifiedColumns: new Set(['email']),
                    isNewRow: false,
                  },
                  rowIndex: 0,
                },
              },
            }),
          ],
        }),
      },
    })

    // User confirms losing non-active dirty results
    const confirmSpy = vi.spyOn(globalThis, 'confirm').mockReturnValue(true)

    // Mock saveCurrentRow to succeed (avoids needing full edit metadata)
    const saveCurrentRowSpy = vi
      .spyOn(useQueryStore.getState(), 'saveCurrentRow')
      .mockResolvedValue(true)

    await useConnectionStore.getState().closeConnection('session-1')

    // confirm should have been called for the non-active dirty result
    expect(confirmSpy).toHaveBeenCalled()
    // saveCurrentRow should ALSO have been called for the active dirty result
    expect(saveCurrentRowSpy).toHaveBeenCalledWith(querySurfaceRef(tabId, 0))
    // Connection should have been closed
    expect(useConnectionStore.getState().activeConnections['session-1']).toBeUndefined()

    confirmSpy.mockRestore()
    saveCurrentRowSpy.mockRestore()
  })
})

describe('useConnectionStore — force close', () => {
  it('closes without prompting via globalThis.confirm even with dirty edits', async () => {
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
          content: 'SELECT 1; SELECT 2',
          tabStatus: 'success',
          connectionId: 'session-1',
          results: [dirtyQueryResult('q1'), dirtyQueryResult('q2')],
        }),
      },
    })

    const confirmSpy = vi.spyOn(globalThis, 'confirm')
    const saveCurrentRowSpy = vi.spyOn(useQueryStore.getState(), 'saveCurrentRow')

    await useConnectionStore.getState().closeConnection('session-1', { force: true })

    expect(confirmSpy).not.toHaveBeenCalled()
    expect(saveCurrentRowSpy).not.toHaveBeenCalled()
    expect(useConnectionStore.getState().activeConnections['session-1']).toBeUndefined()

    confirmSpy.mockRestore()
    saveCurrentRowSpy.mockRestore()
  })
})
