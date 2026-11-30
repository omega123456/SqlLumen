import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ObjectBrowser } from '../../../../components/object-browser/ObjectBrowser'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { ipc } from '../../../ipc-mock'
import { ECOMMERCE_DB } from './ObjectBrowser.fixtures'
import {
  CONN_ID,
  setupConnectedState,
  setupDatabaseNodes,
  setupCopyableObjectNodes,
  expandToUsersTable,
  openContextMenu,
  setUpObjectBrowserTest,
  type CopyableObjectNodeType,
} from './test-helpers'

function setupNodesForCopy(nodeType: 'table' | CopyableObjectNodeType): void {
  if (nodeType === 'table') {
    setupDatabaseNodes()
    expandToUsersTable()
    return
  }
  setupCopyableObjectNodes(nodeType)
}

beforeEach(() => {
  setUpObjectBrowserTest()
})

describe('ObjectBrowser', () => {
  it('design table context menu item opens table-designer tab in alter mode', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    expandToUsersTable()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await openContextMenu(user, 'users')
    await user.click(screen.getByText('Alter table...'))

    const tabs = useWorkspaceStore.getState().tabsByConnection[CONN_ID]
    expect(tabs).toEqual([
      expect.objectContaining({
        type: 'table-designer',
        mode: 'alter',
        objectName: 'users',
        databaseName: ECOMMERCE_DB,
        connectionId: CONN_ID,
        label: 'users',
      }),
    ])
  })

  it('copy-to-host on a database menu opens the dialog with source context and no preselection', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await openContextMenu(user, ECOMMERCE_DB)
    await user.click(screen.getByText('Copy to another host...'))

    expect(await screen.findByRole('heading', { name: 'Copy to another host' })).toBeInTheDocument()
    expect(screen.getByTestId<HTMLInputElement>('copy-source-connection').value).toBe('Test DB')
    expect(screen.getByTestId<HTMLInputElement>('copy-source-database').value).toBe(ECOMMERCE_DB)
    expect(await screen.findByTestId('copy-object-tables-users')).toBeInTheDocument()
    expect(screen.getByTestId<HTMLInputElement>('copy-object-tables-users').checked).toBe(false)
  })

  it.each([
    ['table', 'users', 'copy-object-tables-users'],
    ['procedure', 'sp_recalc', 'copy-object-procedures-sp_recalc'],
    ['function', 'fn_total', 'copy-object-functions-fn_total'],
    ['trigger', 'trg_audit', 'copy-object-triggers-trg_audit'],
    ['event', 'nightly_cleanup', 'copy-object-events-nightly_cleanup'],
  ] as const)(
    'copy-to-host on a %s menu opens the dialog with the correct preselection',
    async (nodeType, nodeLabel, expectedCheckboxTestId) => {
      const user = userEvent.setup()
      setupConnectedState()
      if (nodeType === 'event') {
        ipc.override('list_copyable_objects', () => ({
          tables: [
            { name: 'users', estimatedRows: 100 },
            { name: 'orders', estimatedRows: 500 },
          ],
          procedures: ['sp_recalc'],
          functions: ['fn_total'],
          triggers: ['trg_audit'],
          events: ['nightly_cleanup'],
        }))
      }

      setupNodesForCopy(nodeType)

      render(
        <ObjectBrowser
          connectionId={CONN_ID}
          favouritesOpen={false}
          onToggleFavourites={() => {}}
        />
      )

      await openContextMenu(user, nodeLabel)
      await user.click(screen.getByText('Copy to another host...'))

      expect(
        await screen.findByRole('heading', { name: 'Copy to another host' })
      ).toBeInTheDocument()
      expect(await screen.findByTestId<HTMLInputElement>(expectedCheckboxTestId)).toBeChecked()
    }
  )

  it('create table context menu item on table node opens designer in create mode', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    expandToUsersTable()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await openContextMenu(user, 'users')
    await user.click(screen.getByText('Create table...'))

    const tabs = useWorkspaceStore.getState().tabsByConnection[CONN_ID]
    expect(tabs).toEqual([
      expect.objectContaining({
        type: 'table-designer',
        mode: 'create',
        objectName: '__new_table__',
        databaseName: ECOMMERCE_DB,
        connectionId: CONN_ID,
        label: 'New table',
      }),
    ])
  })

  it('create table context menu item on database node opens designer in create mode', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await openContextMenu(user, ECOMMERCE_DB)
    await user.click(screen.getByTestId('ctx-create-table'))

    const tabs = useWorkspaceStore.getState().tabsByConnection[CONN_ID]
    expect(tabs).toEqual([
      expect.objectContaining({
        type: 'table-designer',
        mode: 'create',
        objectName: '__new_table__',
        databaseName: ECOMMERCE_DB,
        connectionId: CONN_ID,
        label: 'New table',
      }),
    ])
  })

  it('design table item disabled when connection is read-only', async () => {
    const user = userEvent.setup()
    setupConnectedState({ readOnly: true })
    setupDatabaseNodes()
    expandToUsersTable()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await openContextMenu(user, 'users')

    expect(screen.queryByText('Alter table...')).not.toBeInTheDocument()
  })

  it('create table item disabled when connection is read-only', async () => {
    const user = userEvent.setup()
    setupConnectedState({ readOnly: true })
    setupDatabaseNodes()
    expandToUsersTable()

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    await openContextMenu(user, 'users')

    expect(screen.queryByText('Create table...')).not.toBeInTheDocument()
  })
})
