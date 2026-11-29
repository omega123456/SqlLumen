import { describe, expect, it } from 'vitest'

import { ipc } from '../ipc-mock'
import {
  applyTableDdl,
  generateTableDdl,
  loadTableForDesigner,
} from '../../lib/table-designer-commands'
import { TEST_CONNECTION_ID } from '../helpers/test-constants'

describe('loadTableForDesigner', () => {
  it('calls invoke with the correct command and args', async () => {
    const response = {
      tableName: 'users',
      columns: [],
      indexes: [],
      foreignKeys: [],
      properties: {
        engine: 'InnoDB',
        charset: 'utf8mb4',
        collation: 'utf8mb4_unicode_ci',
        autoIncrement: 1,
        rowFormat: 'DYNAMIC',
        comment: '',
      },
    }

    ipc.override('load_table_for_designer', () => response)

    const result = await loadTableForDesigner(TEST_CONNECTION_ID, 'app_db', 'users')

    expect(ipc.payloads('load_table_for_designer')).toEqual([
      { connectionId: TEST_CONNECTION_ID, database: 'app_db', tableName: 'users' },
    ])
    expect(result).toEqual(response)
  })
})

describe('generateTableDdl', () => {
  it('calls invoke with the correct command and request shape', async () => {
    const request = {
      originalSchema: null,
      currentSchema: {
        tableName: '__new_table__',
        columns: [],
        indexes: [],
        foreignKeys: [],
        properties: {
          engine: 'InnoDB',
          charset: 'utf8mb4',
          collation: 'utf8mb4_unicode_ci',
          autoIncrement: null,
          rowFormat: 'DYNAMIC',
          comment: '',
        },
      },
      database: 'mock_db',
      mode: 'create' as const,
    }
    const response = {
      ddl: 'CREATE TABLE `mock_db`.`__new_table__` (...)',
      warnings: [],
    }

    ipc.override('generate_table_ddl', () => response)

    const result = await generateTableDdl(request)

    expect(ipc.calls('generate_table_ddl')).toEqual([{ request }])
    expect(result).toEqual(response)
  })
})

describe('applyTableDdl', () => {
  it('calls invoke with the correct command and args', async () => {
    const result = await applyTableDdl(
      TEST_CONNECTION_ID,
      'app_db',
      'ALTER TABLE `users` ADD COLUMN `x` INT;'
    )

    expect(ipc.payloads('apply_table_ddl')).toEqual([
      {
        connectionId: TEST_CONNECTION_ID,
        database: 'app_db',
        ddl: 'ALTER TABLE `users` ADD COLUMN `x` INT;',
      },
    ])
    expect(result).toBeUndefined()
  })
})
