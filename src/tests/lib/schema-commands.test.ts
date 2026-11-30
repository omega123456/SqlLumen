import { describe, it, expect } from 'vitest'
import { ipc } from '../ipc-mock'
import {
  listDatabases,
  listSchemaObjects,
  listColumns,
  getSchemaInfo,
  getDatabaseDetails,
  listCharsets,
  listCollations,
  getTableForeignKeys,
  createDatabase,
  dropDatabase,
  alterDatabase,
  renameDatabase,
  dropTable,
  truncateTable,
  renameTable,
} from '../../lib/schema-commands'
import type { SchemaObjectRequest } from '../../lib/ipc/requests'
import { TEST_CONNECTION_ID } from '../helpers/test-constants'

const SAMPLE_COLUMNS = [
  {
    name: 'id',
    dataType: 'int',
    nullable: false,
    columnKey: 'PRI',
    defaultValue: null,
    extra: 'auto_increment',
    ordinalPosition: 1,
  },
]

const SAMPLE_FOREIGN_KEYS = [
  {
    name: 'fk_orders_user',
    columnName: 'user_id',
    referencedDatabase: 'mydb',
    referencedTable: 'users',
    referencedColumn: 'id',
    onDelete: 'CASCADE',
    onUpdate: 'CASCADE',
  },
]

const SAMPLE_DATABASE_DETAILS = {
  name: 'mydb',
  defaultCharacterSet: 'utf8mb4',
  defaultCollation: 'utf8mb4_general_ci',
}

function expectCommandCall(commandName: string, args: Record<string, unknown>) {
  expect(ipc.calls(commandName)).toEqual([args])
}

function expectPayloadCall(commandName: string, payload: object) {
  expect(ipc.calls(commandName)).toEqual([{ payload }])
}

const UTF8MB4_MAX_LENGTH = 4

describe('schema commands', () => {
  it('sends the connection id for the connection-wide listings and returns their rows', async () => {
    const charsets = [
      {
        charset: 'utf8mb4',
        description: 'UTF-8',
        defaultCollation: 'utf8mb4_general_ci',
        maxLength: UTF8MB4_MAX_LENGTH,
      },
    ]
    const collations = [{ name: 'utf8mb4_general_ci', charset: 'utf8mb4', isDefault: true }]
    ipc.override('list_databases', () => ['db1', 'db2'])
    ipc.override('list_charsets', () => charsets)
    ipc.override('list_collations', () => collations)

    expect(await listDatabases(TEST_CONNECTION_ID)).toEqual(['db1', 'db2'])
    expect(await listCharsets(TEST_CONNECTION_ID)).toEqual(charsets)
    expect(await listCollations(TEST_CONNECTION_ID)).toEqual(collations)

    expectCommandCall('list_databases', { connectionId: TEST_CONNECTION_ID })
    expectCommandCall('list_charsets', { connectionId: TEST_CONNECTION_ID })
    expectCommandCall('list_collations', { connectionId: TEST_CONNECTION_ID })
  })

  it('maps positional arguments to named payload fields and returns the responses', async () => {
    ipc.override('list_schema_objects', () => ['users', 'orders'])
    ipc.override('list_columns', () => SAMPLE_COLUMNS)
    ipc.override('get_database_details', () => SAMPLE_DATABASE_DETAILS)
    ipc.override('get_table_foreign_keys', () => SAMPLE_FOREIGN_KEYS)

    expect(await listSchemaObjects(TEST_CONNECTION_ID, 'mydb', 'table')).toEqual([
      'users',
      'orders',
    ])
    expect(await listColumns(TEST_CONNECTION_ID, 'mydb', 'users')).toEqual(SAMPLE_COLUMNS)
    expect(await getDatabaseDetails(TEST_CONNECTION_ID, 'mydb')).toEqual(SAMPLE_DATABASE_DETAILS)
    expect(await getTableForeignKeys(TEST_CONNECTION_ID, 'mydb', 'orders')).toEqual(
      SAMPLE_FOREIGN_KEYS
    )
    await dropDatabase(TEST_CONNECTION_ID, 'mydb')
    await renameDatabase(TEST_CONNECTION_ID, 'olddb', 'newdb')
    await dropTable(TEST_CONNECTION_ID, 'mydb', 'users')
    await truncateTable(TEST_CONNECTION_ID, 'mydb', 'users')

    expectPayloadCall('list_schema_objects', {
      connectionId: TEST_CONNECTION_ID,
      database: 'mydb',
      objectType: 'table',
    })
    expectPayloadCall('list_columns', {
      connectionId: TEST_CONNECTION_ID,
      database: 'mydb',
      table: 'users',
    })
    expectPayloadCall('get_database_details', {
      connectionId: TEST_CONNECTION_ID,
      database: 'mydb',
    })
    expectPayloadCall('get_table_foreign_keys', {
      connectionId: TEST_CONNECTION_ID,
      database: 'mydb',
      table: 'orders',
    })
    expectPayloadCall('drop_database', { connectionId: TEST_CONNECTION_ID, name: 'mydb' })
    expectPayloadCall('rename_database', {
      connectionId: TEST_CONNECTION_ID,
      oldName: 'olddb',
      newName: 'newdb',
    })
    expectPayloadCall('drop_table', {
      connectionId: TEST_CONNECTION_ID,
      database: 'mydb',
      table: 'users',
    })
    expectPayloadCall('truncate_table', {
      connectionId: TEST_CONNECTION_ID,
      database: 'mydb',
      table: 'users',
    })
  })

  it('forwards request objects unchanged, including null charset and collation', async () => {
    const schemaInfo = { columns: [], indexes: [], foreignKeys: [], ddl: '', metadata: null }
    const schemaRequest: SchemaObjectRequest = {
      connectionId: TEST_CONNECTION_ID,
      database: 'mydb',
      objectName: 'users',
      objectType: 'table',
    }
    const createRequest = {
      connectionId: TEST_CONNECTION_ID,
      name: 'newdb',
      charset: 'utf8mb4',
      collation: 'utf8mb4_general_ci',
    }
    const alterRequest = {
      connectionId: TEST_CONNECTION_ID,
      name: 'mydb',
      charset: null,
      collation: null,
    }
    const renameRequest = {
      connectionId: TEST_CONNECTION_ID,
      database: 'mydb',
      oldName: 'old_table',
      newName: 'new_table',
    }
    ipc.override('get_schema_info', () => schemaInfo)

    expect(await getSchemaInfo(schemaRequest)).toEqual(schemaInfo)
    await createDatabase(createRequest)
    await alterDatabase(alterRequest)
    await renameTable(renameRequest)

    expectPayloadCall('get_schema_info', schemaRequest)
    expectPayloadCall('create_database', createRequest)
    expectPayloadCall('alter_database', alterRequest)
    expectPayloadCall('rename_table', renameRequest)
  })
})
