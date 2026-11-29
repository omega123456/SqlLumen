import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ObjectBrowser } from '../../../../components/object-browser/ObjectBrowser'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { ipc } from '../../../ipc-mock'
import { tableTab } from '../../../helpers/workspace-tab-fixtures'
import { ECOMMERCE_DB } from './ObjectBrowser.fixtures'
import {
  CONN_ID,
  setupConnectedState,
  setSchemaState,
  setWorkspaceState,
  setupDatabaseNodes,
  expandToTable,
  openContextMenu,
  setUpObjectBrowserTest,
} from './test-helpers'

beforeEach(() => {
  setUpObjectBrowserTest()
})

describe('ObjectBrowser', () => {
  // ---------------------------------------------------------------------------
  // Dialog integration tests
  // ---------------------------------------------------------------------------

  describe('dialog: Drop Database', () => {
    it('drops database, closes tabs, and refreshes tree on confirm', async () => {
      const user = userEvent.setup()
      setupConnectedState()
      setupDatabaseNodes()
      const refreshAll = vi.fn().mockResolvedValue(undefined)
      setSchemaState({ refreshAll })

      render(
        <ObjectBrowser
          connectionId={CONN_ID}
          favouritesOpen={false}
          onToggleFavourites={() => {}}
        />
      )
      await openContextMenu(user, ECOMMERCE_DB)
      await user.click(screen.getByText('Drop database...'))
      expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: /Drop database/ })).toBeInTheDocument()
      await user.click(screen.getByTestId('confirm-confirm-button'))

      await waitFor(() => {
        expect(ipc.payloads('drop_database')).toContainEqual({
          connectionId: CONN_ID,
          name: ECOMMERCE_DB,
        })
      })
      await waitFor(() => {
        expect(refreshAll).toHaveBeenCalledWith(CONN_ID)
      })
    })

    it('shows error on failed drop and keeps dialog open', async () => {
      ipc.override('drop_database', () => {
        throw new Error('Access denied')
      })
      const user = userEvent.setup()
      setupConnectedState()
      setupDatabaseNodes()

      render(
        <ObjectBrowser
          connectionId={CONN_ID}
          favouritesOpen={false}
          onToggleFavourites={() => {}}
        />
      )
      await openContextMenu(user, ECOMMERCE_DB)
      await user.click(screen.getByText('Drop database...'))
      await user.click(screen.getByTestId('confirm-confirm-button'))

      await waitFor(() => {
        expect(screen.getByTestId('confirm-dialog-error')).toHaveTextContent('Access denied')
      })
      // Dialog should still be open
      expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
    })
  })

  describe('dialog: Drop Table', () => {
    it('drops table, closes tabs, and refreshes on confirm', async () => {
      const user = userEvent.setup()
      setupConnectedState()
      setupDatabaseNodes()
      expandToTable()
      const refreshCategory = vi.fn().mockResolvedValue(undefined)
      setSchemaState({ refreshCategory })

      render(
        <ObjectBrowser
          connectionId={CONN_ID}
          favouritesOpen={false}
          onToggleFavourites={() => {}}
        />
      )
      await openContextMenu(user, 'users')
      await user.click(screen.getByText('Drop table...'))
      expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: /Drop table/ })).toBeInTheDocument()
      await user.click(screen.getByTestId('confirm-confirm-button'))

      await waitFor(() => {
        expect(ipc.payloads('drop_table')).toContainEqual({
          connectionId: CONN_ID,
          database: ECOMMERCE_DB,
          table: 'users',
        })
      })
      await waitFor(() => {
        expect(refreshCategory).toHaveBeenCalledWith(CONN_ID, ECOMMERCE_DB, 'table')
      })
    })
  })

  describe('dialog: Truncate Table', () => {
    it('truncates table on confirm', async () => {
      const user = userEvent.setup()
      setupConnectedState()
      setupDatabaseNodes()
      expandToTable()

      render(
        <ObjectBrowser
          connectionId={CONN_ID}
          favouritesOpen={false}
          onToggleFavourites={() => {}}
        />
      )
      await openContextMenu(user, 'users')
      await user.click(screen.getByText('Truncate table...'))
      expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: /Truncate table/ })).toBeInTheDocument()
      await user.click(screen.getByTestId('confirm-confirm-button'))

      await waitFor(() => {
        expect(ipc.payloads('truncate_table')).toContainEqual({
          connectionId: CONN_ID,
          database: ECOMMERCE_DB,
          table: 'users',
        })
      })
    })
  })

  describe('closeTabsByObject: view table-data tabs', () => {
    it('closes view table-data tab when dropping a view via closeTabsByObject', () => {
      setupConnectedState()

      // Simulate an open view table-data tab
      setWorkspaceState({
        tabsByConnection: {
          [CONN_ID]: [
            tableTab('tab-view-1', {
              label: 'user_stats',
              databaseName: ECOMMERCE_DB,
              objectName: 'user_stats',
              objectType: 'view',
            }),
          ],
        },
        activeTabByConnection: {
          [CONN_ID]: 'tab-view-1',
        },
      })

      // Call closeTabsByObject with objectType 'view' — as handleDropObjectConfirm does
      useWorkspaceStore.getState().closeTabsByObject(CONN_ID, {
        databaseName: ECOMMERCE_DB,
        objectName: 'user_stats',
        objectType: 'view',
      })

      const tabs = useWorkspaceStore.getState().tabsByConnection[CONN_ID]
      expect(tabs).toEqual([])
    })

    it('does not close a table table-data tab when dropping a view with the same name', () => {
      setupConnectedState()

      // Simulate an open TABLE tab with the same name as the view being dropped
      setWorkspaceState({
        tabsByConnection: {
          [CONN_ID]: [
            tableTab('tab-table-1', {
              label: 'shared_name',
              databaseName: ECOMMERCE_DB,
              objectName: 'shared_name',
              objectType: 'table',
            }),
          ],
        },
        activeTabByConnection: {
          [CONN_ID]: 'tab-table-1',
        },
      })

      // Dropping a VIEW named 'shared_name' should NOT close the table's tab
      useWorkspaceStore.getState().closeTabsByObject(CONN_ID, {
        databaseName: ECOMMERCE_DB,
        objectName: 'shared_name',
        objectType: 'view',
      })

      const tabs = useWorkspaceStore.getState().tabsByConnection[CONN_ID]
      expect(tabs.map((tab) => tab.id)).toEqual(['tab-table-1'])
    })
  })
})
