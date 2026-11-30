import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ObjectBrowser } from '../../../../components/object-browser/ObjectBrowser'
import { ipc } from '../../../ipc-mock'
import { silenceConsole } from '../../../helpers/console-test-utils'
import { ECOMMERCE_DB } from './ObjectBrowser.fixtures'
import {
  CONN_ID,
  setupConnectedState,
  setSchemaState,
  setupDatabaseNodes,
  expandToUsersTable,
  openContextMenu,
  setUpObjectBrowserTest,
} from './test-helpers'

beforeEach(() => {
  setUpObjectBrowserTest()
})

describe('ObjectBrowser', () => {
  describe('dialog: Rename Table', () => {
    it('renames table, updates tabs, and refreshes on confirm', async () => {
      const user = userEvent.setup()
      setupConnectedState()
      setupDatabaseNodes()
      expandToUsersTable()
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
      await user.click(screen.getByText('Rename table...'))
      expect(screen.getByTestId('rename-dialog')).toBeInTheDocument()
      expect(screen.getByDisplayValue('users')).toBeInTheDocument()

      const input = screen.getByTestId('rename-name-input')
      await user.clear(input)
      await user.type(input, 'customers')
      await user.click(screen.getByTestId('rename-confirm-button'))

      await waitFor(() => {
        expect(ipc.payloads('rename_table')).toContainEqual({
          connectionId: CONN_ID,
          database: ECOMMERCE_DB,
          oldName: 'users',
          newName: 'customers',
        })
      })
      await waitFor(() => {
        expect(refreshCategory).toHaveBeenCalledWith(CONN_ID, ECOMMERCE_DB, 'table')
      })
    })

    it('shows error on failed rename and keeps dialog open', async () => {
      ipc.override('rename_table', () => {
        throw new Error('Table locked')
      })
      const user = userEvent.setup()
      setupConnectedState()
      setupDatabaseNodes()
      expandToUsersTable()

      render(
        <ObjectBrowser
          connectionId={CONN_ID}
          favouritesOpen={false}
          onToggleFavourites={() => {}}
        />
      )
      await openContextMenu(user, 'users')
      await user.click(screen.getByText('Rename table...'))

      const input = screen.getByTestId('rename-name-input')
      await user.clear(input)
      await user.type(input, 'customers')
      await user.click(screen.getByTestId('rename-confirm-button'))

      await waitFor(() => {
        expect(screen.getByTestId('rename-dialog-error')).toHaveTextContent('Table locked')
      })
      expect(screen.getByTestId('rename-dialog')).toBeInTheDocument()
    })
  })

  describe('dialog: Create Database', () => {
    it('opening and closing create database dialog does not trigger a hook-order crash', async () => {
      const user = userEvent.setup()
      setupConnectedState()
      setupDatabaseNodes()
      const consoleErrorSpy = silenceConsole()

      render(
        <ObjectBrowser
          connectionId={CONN_ID}
          favouritesOpen={false}
          onToggleFavourites={() => {}}
        />
      )
      await openContextMenu(user, ECOMMERCE_DB)
      await user.click(screen.getByText('Create database...'))

      await waitFor(() => {
        expect(screen.getByTestId('create-database-dialog')).toBeInTheDocument()
      })

      await user.click(screen.getByTestId('create-db-cancel-button'))

      await waitFor(() => {
        expect(screen.queryByTestId('create-database-dialog')).not.toBeInTheDocument()
      })

      expect(consoleErrorSpy).not.toHaveBeenCalledWith(
        expect.stringContaining('React has detected a change in the order of Hooks called')
      )
    })
  })

  describe('dialog: Alter Database', () => {
    it('opens alter database dialog via context menu', async () => {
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
      await user.click(screen.getByText('Alter database...'))

      await waitFor(() => {
        expect(screen.getByTestId('alter-database-dialog')).toBeInTheDocument()
      })
    })
  })

  describe('dialog: Rename Database', () => {
    it('renames database, updates tabs, and refreshes on confirm', async () => {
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
      await user.click(screen.getByText('Rename database...'))
      expect(screen.getByTestId('rename-dialog')).toBeInTheDocument()
      expect(screen.getByTestId('rename-dialog-warning')).toBeInTheDocument()
      expect(screen.getByDisplayValue(ECOMMERCE_DB)).toBeInTheDocument()

      const input = screen.getByTestId('rename-name-input')
      await user.clear(input)
      await user.type(input, 'production_db')
      await user.click(screen.getByTestId('rename-confirm-button'))

      await waitFor(() => {
        expect(ipc.payloads('rename_database')).toContainEqual({
          connectionId: CONN_ID,
          oldName: ECOMMERCE_DB,
          newName: 'production_db',
        })
      })
      await waitFor(() => {
        expect(refreshAll).toHaveBeenCalledWith(CONN_ID)
      })
    })
  })
})
