import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { useTableDesignerStore } from '../../../stores/table-designer-store'
import { TEST_TAB_ID } from '../../helpers/test-constants'
import {
  CREATE_AUDIT_LOG_DDL_REQUEST,
  DDL_DEBOUNCE_MS,
  ROLE_ID_COLUMN_INDEX,
  TINYINT_DISPLAY_LENGTH,
  VARCHAR_DEFAULT_LENGTH,
} from './store.fixtures'
import {
  getGenerateDdlCalls,
  initCreateTab,
  seedAlterTab,
  cleanUpTableDesignerStoreTest,
  setUpTableDesignerStoreTest,
} from './test-helpers'

beforeEach(() => {
  setUpTableDesignerStoreTest()
})
afterEach(() => {
  cleanUpTableDesignerStoreTest()
})

describe('useTableDesignerStore — column operations', () => {
  it('addColumn appends a new blank column', () => {
    initCreateTab()
    useTableDesignerStore.getState().addColumn(TEST_TAB_ID)

    const columns = useTableDesignerStore.getState().tabs[TEST_TAB_ID].currentSchema.columns

    expect(columns[columns.length - 1]).toEqual({
      name: '',
      type: 'VARCHAR',
      length: '255',
      nullable: true,
      isPrimaryKey: false,
      isAutoIncrement: false,
      defaultValue: { tag: 'NO_DEFAULT' },
      comment: '',
      originalName: '',
    })
  })

  it('changing a column type applies the type-aware default length and clears unsupported modifiers', () => {
    seedAlterTab()

    useTableDesignerStore
      .getState()
      .updateColumn(TEST_TAB_ID, { index: 0, field: 'typeModifier', value: 'UNSIGNED' })
    useTableDesignerStore
      .getState()
      .updateColumn(TEST_TAB_ID, { index: 0, field: 'type', value: 'TINYINT' })

    const column = useTableDesignerStore.getState().tabs[TEST_TAB_ID].currentSchema.columns[0]
    expect(column).toMatchObject({ length: TINYINT_DISPLAY_LENGTH, typeModifier: 'UNSIGNED' })

    useTableDesignerStore
      .getState()
      .updateColumn(TEST_TAB_ID, { index: 0, field: 'type', value: 'VARCHAR' })
    const varcharColumn =
      useTableDesignerStore.getState().tabs[TEST_TAB_ID].currentSchema.columns[0]
    expect(varcharColumn).toMatchObject({ length: VARCHAR_DEFAULT_LENGTH, typeModifier: '' })
  })

  it('type changes preserve compatible non-signed modifiers', () => {
    seedAlterTab()

    useTableDesignerStore
      .getState()
      .updateColumn(TEST_TAB_ID, { index: 0, field: 'typeModifier', value: 'UNSIGNED ZEROFILL' })
    useTableDesignerStore
      .getState()
      .updateColumn(TEST_TAB_ID, { index: 0, field: 'type', value: 'INT' })
    expect(
      useTableDesignerStore.getState().tabs[TEST_TAB_ID].currentSchema.columns[0]?.typeModifier
    ).toBe('UNSIGNED ZEROFILL')

    useTableDesignerStore
      .getState()
      .updateColumn(TEST_TAB_ID, { index: 1, field: 'type', value: 'CHAR' })
    useTableDesignerStore
      .getState()
      .updateColumn(TEST_TAB_ID, { index: 1, field: 'typeModifier', value: 'BINARY' })
    useTableDesignerStore
      .getState()
      .updateColumn(TEST_TAB_ID, { index: 1, field: 'type', value: 'CHAR' })
    expect(
      useTableDesignerStore.getState().tabs[TEST_TAB_ID].currentSchema.columns[1]?.typeModifier
    ).toBe('BINARY')
  })

  it('length updates are clamped to the selected type maximum', () => {
    seedAlterTab()

    useTableDesignerStore
      .getState()
      .updateColumn(TEST_TAB_ID, { index: 0, field: 'type', value: 'TINYINT' })
    useTableDesignerStore
      .getState()
      .updateColumn(TEST_TAB_ID, { index: 0, field: 'length', value: '255' })

    expect(
      useTableDesignerStore.getState().tabs[TEST_TAB_ID].currentSchema.columns[0]
    ).toMatchObject({ length: TINYINT_DISPLAY_LENGTH })
  })

  it('deleteColumn removes the column at given index', () => {
    seedAlterTab()
    useTableDesignerStore.getState().deleteColumn(TEST_TAB_ID, 1)
    expect(
      useTableDesignerStore
        .getState()
        .tabs[TEST_TAB_ID].currentSchema.columns.map((column) => column.name)
    ).toEqual(['id', 'role_id'])
  })

  it('deleteColumn removes index entries that referenced the deleted column', () => {
    seedAlterTab()
    useTableDesignerStore.getState().deleteColumn(TEST_TAB_ID, ROLE_ID_COLUMN_INDEX)

    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].currentSchema.indexes).toEqual([
      { name: 'PRIMARY', indexType: 'PRIMARY', columns: ['id'] },
      { name: 'idx_email', indexType: 'UNIQUE', columns: ['email'] },
    ])
  })

  it('deleteColumn removes FK entries where sourceColumn matches', () => {
    seedAlterTab()
    useTableDesignerStore.getState().deleteColumn(TEST_TAB_ID, ROLE_ID_COLUMN_INDEX)
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].currentSchema.foreignKeys).toEqual([])
  })

  it('reorderColumn moves column from one index to another', () => {
    seedAlterTab()
    useTableDesignerStore.getState().reorderColumn(TEST_TAB_ID, ROLE_ID_COLUMN_INDEX, 1)

    expect(
      useTableDesignerStore
        .getState()
        .tabs[TEST_TAB_ID].currentSchema.columns.map((column) => column.name)
    ).toEqual(['id', 'role_id', 'email'])
  })

  it('updateColumn with name field updates index columns and FK sourceColumn references', () => {
    seedAlterTab()
    useTableDesignerStore.getState().updateColumn(TEST_TAB_ID, {
      index: ROLE_ID_COLUMN_INDEX,
      field: 'name',
      value: 'account_role_id',
    })

    const tab = useTableDesignerStore.getState().tabs[TEST_TAB_ID]
    expect(
      tab.currentSchema.indexes.find((index) => index.name === 'idx_role_id')?.columns
    ).toEqual(['account_role_id'])
    expect(tab.currentSchema.foreignKeys[0]?.sourceColumn).toBe('account_role_id')
  })

  it('updateColumn sets validationErrors for empty name', () => {
    seedAlterTab()
    useTableDesignerStore
      .getState()
      .updateColumn(TEST_TAB_ID, { index: 1, field: 'name', value: '' })
    expect(
      useTableDesignerStore.getState().tabs[TEST_TAB_ID].validationErrors['columns.1.name']
    ).toBe('Column name is required')
  })

  it('updateColumn sets validationErrors for duplicate name', () => {
    seedAlterTab()
    useTableDesignerStore
      .getState()
      .updateColumn(TEST_TAB_ID, { index: 1, field: 'name', value: 'id' })
    expect(
      useTableDesignerStore.getState().tabs[TEST_TAB_ID].validationErrors['columns.1.name']
    ).toBe('Duplicate column name')
  })

  it('updateColumn clears validationErrors when name becomes valid', () => {
    seedAlterTab()
    useTableDesignerStore
      .getState()
      .updateColumn(TEST_TAB_ID, { index: 1, field: 'name', value: '' })
    useTableDesignerStore
      .getState()
      .updateColumn(TEST_TAB_ID, { index: 1, field: 'name', value: 'email_address' })
    expect(
      useTableDesignerStore.getState().tabs[TEST_TAB_ID].validationErrors['columns.1.name']
    ).toBeUndefined()
  })
})

describe('useTableDesignerStore — table name', () => {
  it('updateTableName sets currentSchema.tableName and schedules DDL regen', async () => {
    initCreateTab()
    useTableDesignerStore.getState().updateTableName(TEST_TAB_ID, 'audit_log')

    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].currentSchema.tableName).toBe(
      'audit_log'
    )
    expect(getGenerateDdlCalls()).toEqual([])

    await vi.advanceTimersByTimeAsync(DDL_DEBOUNCE_MS)
    expect(getGenerateDdlCalls()).toEqual([CREATE_AUDIT_LOG_DDL_REQUEST])
  })

  it('updateTableName sets validationErrors.tableName when name is empty', () => {
    initCreateTab()
    useTableDesignerStore.getState().updateTableName(TEST_TAB_ID, '')
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].validationErrors.tableName).toBe(
      'Table name is required'
    )
  })

  it('updateTableName clears validationErrors.tableName when name is non-empty', () => {
    initCreateTab()
    useTableDesignerStore.getState().updateTableName(TEST_TAB_ID, '')
    useTableDesignerStore.getState().updateTableName(TEST_TAB_ID, 'audit_log')
    expect(
      useTableDesignerStore.getState().tabs[TEST_TAB_ID].validationErrors.tableName
    ).toBeUndefined()
  })
})

describe('useTableDesignerStore — index operations', () => {
  it('addIndex appends a new blank index', () => {
    initCreateTab()
    useTableDesignerStore.getState().addIndex(TEST_TAB_ID)
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].currentSchema.indexes[0]).toEqual({
      name: '',
      indexType: 'INDEX',
      columns: [],
    })
  })

  it('deleteIndex removes the index at given index', () => {
    seedAlterTab()
    useTableDesignerStore.getState().deleteIndex(TEST_TAB_ID, 1)
    expect(
      useTableDesignerStore
        .getState()
        .tabs[TEST_TAB_ID].currentSchema.indexes.map((index) => index.name)
    ).toEqual(['PRIMARY', 'idx_role_id'])
  })

  it('updateIndex updates a field on the index', () => {
    seedAlterTab()
    useTableDesignerStore
      .getState()
      .updateIndex(TEST_TAB_ID, { index: 1, field: 'name', value: 'uniq_email' })
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].currentSchema.indexes[1]?.name).toBe(
      'uniq_email'
    )
  })

  it('addIndex followed by updateIndex with duplicate name sets validationErrors', () => {
    const appendedIndexPosition = 3
    seedAlterTab()
    useTableDesignerStore.getState().addIndex(TEST_TAB_ID)
    useTableDesignerStore
      .getState()
      .updateIndex(TEST_TAB_ID, { index: appendedIndexPosition, field: 'name', value: 'idx_email' })

    expect(
      useTableDesignerStore.getState().tabs[TEST_TAB_ID].validationErrors['indexes.1.name']
    ).toBe('Duplicate index name')
    expect(
      useTableDesignerStore.getState().tabs[TEST_TAB_ID].validationErrors['indexes.3.name']
    ).toBe('Duplicate index name')
  })

  it('updateIndex with zero columns sets validationErrors', () => {
    seedAlterTab()
    useTableDesignerStore
      .getState()
      .updateIndex(TEST_TAB_ID, { index: 1, field: 'columns', value: [] })

    expect(
      useTableDesignerStore.getState().tabs[TEST_TAB_ID].validationErrors['indexes.1.columns']
    ).toBe('At least one column required')
  })
})

describe('useTableDesignerStore — FK operations', () => {
  it('addForeignKey appends a new blank FK', () => {
    initCreateTab()
    useTableDesignerStore.getState().addForeignKey(TEST_TAB_ID)
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].currentSchema.foreignKeys[0]).toEqual(
      {
        name: '',
        sourceColumn: '',
        referencedDatabase: 'app_db',
        referencedTable: '',
        referencedColumn: '',
        onDelete: 'NO ACTION',
        onUpdate: 'NO ACTION',
        isComposite: false,
      }
    )
  })

  it('deleteForeignKey removes the FK at given index', () => {
    seedAlterTab()
    useTableDesignerStore.getState().deleteForeignKey(TEST_TAB_ID, 0)
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].currentSchema.foreignKeys).toEqual([])
  })
})

describe('useTableDesignerStore — properties', () => {
  it('updateProperties updates a property field', () => {
    initCreateTab()
    useTableDesignerStore.getState().updateProperties(TEST_TAB_ID, 'comment', 'logs table')
    expect(
      useTableDesignerStore.getState().tabs[TEST_TAB_ID].currentSchema.properties.comment
    ).toBe('logs table')
  })
})
