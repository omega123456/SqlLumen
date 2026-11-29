import { describe, it, expect, beforeEach } from 'vitest'
import { ipc } from '../../ipc-mock'
import {
  fetchTableData,
  updateTableRow,
  insertTableRow,
  deleteTableRow,
} from '../../../lib/table-data-commands'
import type { FilterCondition, PrimaryKeyInfo } from '../../../types/schema'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import {
  SECOND_ROW_ID,
  DEFAULT_FETCH_RESPONSE,
  DEFAULT_INSERT_RESPONSE,
  setUpTableDataCommandsTest,
  payloadOf,
} from './test-helpers'

beforeEach(() => {
  setUpTableDataCommandsTest()
})

describe('fetchTableData', () => {
  it('invokes fetch_table_data and returns response', async () => {
    const result = await fetchTableData({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      database: 'mydb',
      table: 'users',
      page: 1,
      pageSize: 1000,
    })
    expect(result.columns).toEqual(DEFAULT_FETCH_RESPONSE.columns)
    expect(result.rows).toEqual([[1], [SECOND_ROW_ID]])
    expect(result.primaryKey?.keyColumns).toEqual(['id'])
    expect(ipc.payloads('fetch_table_data')).toEqual([
      expect.objectContaining({
        connectionId: TEST_CONNECTION_ID,
        tabId: TEST_TAB_ID,
        database: 'mydb',
        table: 'users',
        page: 1,
        pageSize: 1000,
      }),
    ])
  })

  it('invokes with sort and filter params', async () => {
    const filterModel: FilterCondition[] = [{ column: 'name', operator: 'LIKE', value: '%Alice%' }]

    await fetchTableData({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      database: 'mydb',
      table: 'users',
      page: 1,
      pageSize: 50,
      sortColumn: 'id',
      sortDirection: 'asc',
      filterModel: filterModel,
    })
    expect(ipc.payloads('fetch_table_data')).toEqual([
      expect.objectContaining({
        connectionId: TEST_CONNECTION_ID,
        tabId: TEST_TAB_ID,
        database: 'mydb',
        table: 'users',
        page: 1,
        pageSize: 50,
        sortColumn: 'id',
        sortDirection: 'asc',
        filterModel: filterModel,
      }),
    ])
  })

  it('maps filter conditions to backend format', async () => {
    const filterModel: FilterCondition[] = [{ column: 'name', operator: '==', value: 'Alice' }]

    await fetchTableData({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      database: 'mydb',
      table: 'users',
      page: 1,
      pageSize: 1000,
      filterModel: filterModel,
    })

    expect(ipc.payloads('fetch_table_data')).toEqual([
      expect.objectContaining({
        tabId: TEST_TAB_ID,
        filterModel: [{ column: 'name', operator: '==', value: 'Alice' }],
      }),
    ])
  })

  it('sends multiple filter conditions including same column', async () => {
    const filterModel: FilterCondition[] = [
      { column: 'price', operator: '>', value: '10' },
      { column: 'price', operator: '<', value: '100' },
    ]

    await fetchTableData({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      database: 'mydb',
      table: 'events',
      page: 1,
      pageSize: 100,
      filterModel: filterModel,
    })

    const capturedArgs = payloadOf(ipc.calls('fetch_table_data')[0])
    expect(capturedArgs.filterModel).toEqual([
      { column: 'price', operator: '>', value: '10' },
      { column: 'price', operator: '<', value: '100' },
    ])
  })

  it('preserves enumValues from fetch_table_data responses', async () => {
    ipc.override('fetch_table_data', () => ({
      columns: [
        {
          name: 'status',
          dataType: 'ENUM',
          isBooleanAlias: false,
          enumValues: ['active', 'disabled'],
          isNullable: true,
          isPrimaryKey: false,
          isUniqueKey: false,
          hasDefault: false,
          columnDefault: null,
          isBinary: false,
          isAutoIncrement: false,
        },
      ],
      rows: [['active']],
      currentPage: 1,
      pageSize: 1000,
      primaryKey: { keyColumns: ['id'], hasAutoIncrement: true, isUniqueKeyFallback: false },
      executionTimeMs: 10,
    }))

    const result = await fetchTableData({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      database: 'mydb',
      table: 'users',
      page: 1,
      pageSize: 1000,
    })

    expect(result.columns[0].enumValues).toEqual(['active', 'disabled'])
  })

  it('preserves setValues from fetch_table_data responses', async () => {
    ipc.override('fetch_table_data', () => ({
      columns: [
        {
          name: 'flags',
          dataType: 'SET',
          isBooleanAlias: false,
          setValues: ['alpha', 'beta', 'gamma'],
          isNullable: true,
          isPrimaryKey: false,
          isUniqueKey: false,
          hasDefault: false,
          columnDefault: null,
          isBinary: false,
          isAutoIncrement: false,
        },
      ],
      rows: [['alpha,gamma']],
      currentPage: 1,
      pageSize: 1000,
      primaryKey: { keyColumns: ['id'], hasAutoIncrement: true, isUniqueKeyFallback: false },
      executionTimeMs: 10,
    }))

    const result = await fetchTableData({
      connectionId: TEST_CONNECTION_ID,
      tabId: TEST_TAB_ID,
      database: 'mydb',
      table: 'users',
      page: 1,
      pageSize: 1000,
    })

    expect(result.columns[0].setValues).toEqual(['alpha', 'beta', 'gamma'])
  })
})

describe('updateTableRow', () => {
  it('invokes update_table_row with correct params', async () => {
    await updateTableRow({
      connectionId: TEST_CONNECTION_ID,
      database: 'mydb',
      table: 'users',
      primaryKeyColumns: ['id'],
      originalPrimaryKeyValues: { id: 1 },
      updatedValues: { name: 'Updated' },
    })

    expect(ipc.payloads('update_table_row')).toEqual([
      {
        connectionId: TEST_CONNECTION_ID,
        database: 'mydb',
        table: 'users',
        primaryKeyColumns: ['id'],
        originalPrimaryKeyValues: { id: 1 },
        updatedValues: { name: 'Updated' },
      },
    ])
  })
})

describe('insertTableRow', () => {
  it('invokes insert_table_row and returns result', async () => {
    const pkInfo: PrimaryKeyInfo = {
      keyColumns: ['id'],
      hasAutoIncrement: true,
      isUniqueKeyFallback: false,
    }

    const result = await insertTableRow({
      connectionId: TEST_CONNECTION_ID,
      database: 'mydb',
      table: 'users',
      values: { name: 'Charlie' },
      primaryKeyInfo: pkInfo,
    })

    expect(result).toEqual(DEFAULT_INSERT_RESPONSE)
    expect(ipc.payloads('insert_table_row')).toEqual([
      expect.objectContaining({
        connectionId: TEST_CONNECTION_ID,
        database: 'mydb',
        table: 'users',
        values: { name: 'Charlie' },
      }),
    ])
  })
})

describe('deleteTableRow', () => {
  it('invokes delete_table_row with correct params', async () => {
    await deleteTableRow({
      connectionId: TEST_CONNECTION_ID,
      database: 'mydb',
      table: 'users',
      primaryKeyColumns: ['id'],
      primaryKeyValues: { id: 1 },
    })

    expect(ipc.payloads('delete_table_row')).toEqual([
      expect.objectContaining({
        connectionId: TEST_CONNECTION_ID,
        database: 'mydb',
        table: 'users',
        primaryKeyColumns: ['id'],
        primaryKeyValues: { id: 1 },
      }),
    ])
  })
})
