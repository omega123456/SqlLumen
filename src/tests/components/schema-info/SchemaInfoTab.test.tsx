import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SchemaInfoTab } from '../../../components/schema-info/SchemaInfoTab'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { requireTabOfType, resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import { ipc } from '../../ipc-mock'
import type { SchemaInfoTab as SchemaInfoTabType, SchemaInfoResponse } from '../../../types/schema'
import { schemaInfoTab, schemaInfoTabInput } from '../../helpers/workspace-tab-fixtures'
import { TEST_CONNECTION_ID, TEST_DATABASE, TEST_TAB_ID } from '../../helpers/test-constants'

function makeTab(overrides: Partial<SchemaInfoTabType> = {}): SchemaInfoTabType {
  return schemaInfoTab(TEST_TAB_ID, { databaseName: 'mydb', ...overrides })
}

function makeSchemaInfoResponse(overrides: Partial<SchemaInfoResponse> = {}): SchemaInfoResponse {
  return {
    columns: [
      {
        name: 'id',
        dataType: 'bigint',
        nullable: false,
        columnKey: 'PRI',
        defaultValue: null,
        extra: 'auto_increment',
        ordinalPosition: 1,
      },
      {
        name: 'name',
        dataType: 'varchar',
        nullable: false,
        columnKey: '',
        defaultValue: null,
        extra: '',
        ordinalPosition: 2,
      },
    ],
    indexes: [
      {
        name: 'PRIMARY',
        indexType: 'BTREE',
        cardinality: 1000,
        columns: ['id'],
        isVisible: true,
        isUnique: true,
      },
    ],
    foreignKeys: [],
    ddl: 'CREATE TABLE `users` (`id` bigint NOT NULL)',
    metadata: {
      engine: 'InnoDB',
      collation: 'utf8mb4_general_ci',
      autoIncrement: 101,
      createTime: '2023-01-01',
      tableRows: 1000,
      dataLength: 16384,
      indexLength: 8192,
    },
    ...overrides,
  }
}

beforeEach(() => {
  resetWorkspaceStore({ visibleConnectionSessionId: TEST_CONNECTION_ID })
})

describe('SchemaInfoTab', () => {
  it('renders loading state while fetching', () => {
    // Never resolve the promise to keep loading
    ipc.override('get_schema_info', () => new Promise(() => {}))
    const tab = makeTab()

    render(<SchemaInfoTab tab={tab} />)

    expect(screen.getByTestId('schema-info-tab')).toBeInTheDocument()
    expect(screen.getByText('Loading schema info...')).toBeInTheDocument()
  })

  it('renders error state on fetch failure', async () => {
    ipc.override('get_schema_info', () => {
      throw new Error('Connection failed')
    })
    const tab = makeTab()

    render(<SchemaInfoTab tab={tab} />)

    await waitFor(() => {
      expect(screen.getByText(/Failed to load schema info: Connection failed/)).toBeInTheDocument()
    })
  })

  it('renders the page header and opens the designer and data tabs from it', async () => {
    const user = userEvent.setup()
    ipc.override('get_schema_info', () => makeSchemaInfoResponse())

    render(<SchemaInfoTab tab={makeTab()} />)

    const header = await screen.findByTestId('schema-info-header')
    expect(screen.getByRole('heading', { name: 'users' })).toBeInTheDocument()
    expect(header).toHaveTextContent('Table · mydb')

    await user.click(screen.getByTestId('schema-info-alter-table'))
    await user.click(screen.getByTestId('schema-info-view-data'))

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID] ?? []
    expect(tabs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'table-designer', mode: 'alter', objectName: 'users' }),
        expect.objectContaining({ type: 'table-data', objectName: 'users', databaseName: 'mydb' }),
      ])
    )
  })

  it('shows only View data for views and no header actions for routines', async () => {
    ipc.override('get_schema_info', () =>
      makeSchemaInfoResponse({ indexes: [], foreignKeys: [], metadata: null })
    )
    const { unmount } = render(<SchemaInfoTab tab={makeTab({ objectType: 'view' })} />)

    expect(await screen.findByTestId('schema-info-view-data')).toBeInTheDocument()
    expect(screen.getByTestId('schema-info-header')).toHaveTextContent('View · mydb')
    expect(screen.queryByTestId('schema-info-alter-table')).not.toBeInTheDocument()
    unmount()

    render(<SchemaInfoTab tab={makeTab({ objectType: 'procedure' })} />)
    expect(await screen.findByTestId('schema-info-header')).toHaveTextContent('Procedure · mydb')
    expect(screen.queryByTestId('schema-info-view-data')).not.toBeInTheDocument()
  })

  it('shows correct sub-tabs for table (all 4)', async () => {
    ipc.override('get_schema_info', () => makeSchemaInfoResponse())
    const tab = makeTab({ objectType: 'table' })

    render(<SchemaInfoTab tab={tab} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Columns' })).toBeInTheDocument()
    })
    expect(screen.getByText('Indexes')).toBeInTheDocument()
    expect(screen.getByText('Foreign keys')).toBeInTheDocument()
    expect(screen.getByText('DDL')).toBeInTheDocument()
  })

  it('shows correct sub-tabs for view (columns + ddl)', async () => {
    ipc.override('get_schema_info', () =>
      makeSchemaInfoResponse({ indexes: [], foreignKeys: [], metadata: null })
    )
    const tab = makeTab({ objectType: 'view' })

    render(<SchemaInfoTab tab={tab} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Columns' })).toBeInTheDocument()
    })
    expect(screen.getByText('DDL')).toBeInTheDocument()
    expect(screen.queryByText('Indexes')).not.toBeInTheDocument()
    expect(screen.queryByText('Foreign keys')).not.toBeInTheDocument()
  })

  it('shows correct sub-tabs for procedure (ddl only)', async () => {
    ipc.override('get_schema_info', () =>
      makeSchemaInfoResponse({ columns: [], indexes: [], foreignKeys: [], metadata: null })
    )
    const tab = makeTab({ objectType: 'procedure' })

    render(<SchemaInfoTab tab={tab} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'DDL' })).toBeInTheDocument()
    })
    expect(screen.queryByText('Columns')).not.toBeInTheDocument()
    expect(screen.queryByText('Indexes')).not.toBeInTheDocument()
    expect(screen.queryByText('Foreign keys')).not.toBeInTheDocument()
  })

  it('shows column count stat on every table sub-tab', async () => {
    const user = userEvent.setup()
    const schemaInfo = makeSchemaInfoResponse()
    const expectedColumnCountText = schemaInfo.columns.length.toLocaleString()
    ipc.override('get_schema_info', () => schemaInfo)

    useWorkspaceStore.getState().openTab(schemaInfoTabInput({ databaseName: 'mydb' }))
    const tab = requireTabOfType(
      useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0],
      'schema-info'
    )

    const { rerender } = render(<SchemaInfoTab tab={tab} />)

    await waitFor(() => {
      expect(screen.getByTestId('stats-columns-card')).toBeInTheDocument()
    })
    expect(screen.getByTestId('stats-columns-card')).toHaveTextContent(expectedColumnCountText)

    await user.click(screen.getByRole('button', { name: 'DDL' }))

    const updatedTab = requireTabOfType(
      useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0],
      'schema-info'
    )
    rerender(<SchemaInfoTab tab={updatedTab} />)

    expect(screen.getByTestId('stats-columns-card')).toBeInTheDocument()
    expect(screen.getByTestId('stats-columns-card')).toHaveTextContent(expectedColumnCountText)
  })

  it('renders stats row for tables, not for other types', async () => {
    ipc.override('get_schema_info', () => makeSchemaInfoResponse())
    const tableTab = makeTab({ objectType: 'table' })

    const { unmount } = render(<SchemaInfoTab tab={tableTab} />)

    await waitFor(() => {
      expect(screen.getByTestId('stats-row')).toBeInTheDocument()
    })

    unmount()

    ipc.override('get_schema_info', () =>
      makeSchemaInfoResponse({ columns: [], indexes: [], foreignKeys: [], metadata: null })
    )
    const viewTab = makeTab({ id: 'tab-view', objectType: 'view' })

    render(<SchemaInfoTab tab={viewTab} />)

    await waitFor(() => {
      expect(screen.getByTestId('schema-info-tab')).toBeInTheDocument()
    })
    expect(screen.queryByTestId('stats-row')).not.toBeInTheDocument()
  })

  it('clicking sub-tab changes active sub-tab in store', async () => {
    const user = userEvent.setup()
    ipc.override('get_schema_info', () => makeSchemaInfoResponse())

    // Set up the tab in the workspace store to track sub-tab changes
    useWorkspaceStore.getState().openTab(schemaInfoTabInput({ databaseName: 'mydb' }))

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const tab = requireTabOfType(tabs[0], 'schema-info')

    render(<SchemaInfoTab tab={tab} />)

    await waitFor(() => {
      expect(screen.getByText('DDL')).toBeInTheDocument()
    })

    await user.click(screen.getByText('DDL'))

    const updatedTabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    expect(updatedTabs[0].subTabId).toBe('ddl')
  })

  it('calls getSchemaInfo with correct args on mount', async () => {
    ipc.override('get_schema_info', () => makeSchemaInfoResponse())
    const tab = makeTab({
      connectionId: 'conn-2',
      databaseName: TEST_DATABASE,
      objectName: 'orders',
      objectType: 'view',
    })

    render(<SchemaInfoTab tab={tab} />)

    await waitFor(() => {
      expect(ipc.payloads('get_schema_info')).toContainEqual({
        connectionId: 'conn-2',
        database: TEST_DATABASE,
        objectName: 'orders',
        objectType: 'view',
      })
    })
  })
})
