import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { useTableDesignerStore } from '../../../stores/table-designer-store'
import type { TableDesignerSchema } from '../../../types/schema'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function defaultProperties() {
  return {
    engine: 'InnoDB',
    charset: 'utf8mb4',
    collation: 'utf8mb4_unicode_ci',
    autoIncrement: null,
    rowFormat: 'DEFAULT',
    comment: '',
  }
}

const loadedSchema: TableDesignerSchema = {
  tableName: 'users',
  columns: [
    {
      name: 'id',
      type: 'INT',
      length: '11',
      nullable: false,
      isPrimaryKey: true,
      isAutoIncrement: true,
      defaultValue: { tag: 'NO_DEFAULT' },
      comment: '',
      originalName: 'id',
    },
    {
      name: 'email',
      type: 'VARCHAR',
      length: '255',
      nullable: false,
      isPrimaryKey: false,
      isAutoIncrement: false,
      defaultValue: { tag: 'NO_DEFAULT' },
      comment: '',
      originalName: 'email',
    },
    {
      name: 'role_id',
      type: 'INT',
      length: '11',
      nullable: true,
      isPrimaryKey: false,
      isAutoIncrement: false,
      defaultValue: { tag: 'NULL_DEFAULT' },
      comment: '',
      originalName: 'role_id',
    },
  ],
  indexes: [
    { name: 'PRIMARY', indexType: 'PRIMARY', columns: ['id'] },
    { name: 'idx_email', indexType: 'UNIQUE', columns: ['email'] },
    { name: 'idx_role_id', indexType: 'INDEX', columns: ['role_id'] },
  ],
  foreignKeys: [
    {
      name: 'fk_users_role',
      sourceColumn: 'role_id',
      referencedDatabase: 'app_db',
      referencedTable: 'roles',
      referencedColumn: 'id',
      onDelete: 'NO ACTION',
      onUpdate: 'NO ACTION',
      isComposite: false,
    },
  ],
  properties: defaultProperties(),
}

function getGenerateDdlCalls() {
  return ipc.calls('generate_table_ddl')
}

let loadTableForDesignerImpl: () => Promise<TableDesignerSchema> | TableDesignerSchema
let generateTableDdlImpl: () =>
  Promise<{ ddl: string; warnings: string[] }> | { ddl: string; warnings: string[] }

function registerTableDesignerIpc() {
  ipc.override('load_table_for_designer', () => loadTableForDesignerImpl())
  ipc.override('generate_table_ddl', () => generateTableDdlImpl())
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })

  return { promise, resolve, reject }
}

function initCreateTab(tabId = 'tab-1') {
  useTableDesignerStore.getState().initTab(tabId, {
    mode: 'create',
    connectionId: 'conn-1',
    databaseName: 'app_db',
    objectName: '__new_table__',
  })
}

function initAlterTab(tabId = 'tab-1') {
  useTableDesignerStore.getState().initTab(tabId, {
    mode: 'alter',
    connectionId: 'conn-1',
    databaseName: 'app_db',
    objectName: 'users',
  })
}

function seedAlterTab(tabId = 'tab-1') {
  initAlterTab(tabId)
  useTableDesignerStore.setState((state) => ({
    tabs: {
      ...state.tabs,
      [tabId]: {
        ...state.tabs[tabId],
        originalSchema: clone(loadedSchema),
        currentSchema: clone(loadedSchema),
        isDirty: false,
      },
    },
  }))
}

beforeEach(() => {
  vi.useFakeTimers()

  Object.keys(useTableDesignerStore.getState().tabs).forEach((tabId) => {
    useTableDesignerStore.getState().cleanupTab(tabId)
  })

  for (const tabId of ['tab-1', 'tab-2', 'debounce-tab', 'load-tab']) {
    useTableDesignerStore.getState().cleanupTab(tabId)
  }

  useTableDesignerStore.setState({ tabs: {} })
  loadTableForDesignerImpl = () => clone(loadedSchema)
  generateTableDdlImpl = () => ({ ddl: 'CREATE TABLE users (...);', warnings: [] })
  registerTableDesignerIpc()
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
})

describe('useTableDesignerStore — initTab', () => {
  it('initTab creates tab state with correct initial values in alter mode', () => {
    initAlterTab()

    const tab = useTableDesignerStore.getState().tabs['tab-1']
    expect(tab.connectionId).toBe('conn-1')
    expect(tab.databaseName).toBe('app_db')
    expect(tab.objectName).toBe('users')
    expect(tab.mode).toBe('alter')
    expect(tab.originalSchema).toBeNull()
    expect(tab.currentSchema).toEqual({
      tableName: '',
      columns: [],
      indexes: [],
      foreignKeys: [],
      properties: defaultProperties(),
    })
    expect(tab.isDirty).toBe(false)
    expect(tab.selectedSubTab).toBe('columns')
  })

  it('initTab creates tab state with empty schema in create mode', () => {
    initCreateTab()

    expect(useTableDesignerStore.getState().tabs['tab-1'].currentSchema).toEqual({
      tableName: '',
      columns: [],
      indexes: [],
      foreignKeys: [],
      properties: defaultProperties(),
    })
  })

  it('initTab is idempotent — does not overwrite existing tab state', () => {
    initCreateTab()
    useTableDesignerStore.getState().addColumn('tab-1')

    useTableDesignerStore.getState().initTab('tab-1', {
      mode: 'alter',
      connectionId: 'conn-2',
      databaseName: 'other_db',
      objectName: 'other_table',
    })

    const tab = useTableDesignerStore.getState().tabs['tab-1']
    expect(tab.connectionId).toBe('conn-1')
    expect(tab.mode).toBe('create')
    expect(tab.currentSchema.columns).toHaveLength(1)
  })
})

describe('useTableDesignerStore — isDirty', () => {
  it('isDirty is false for a blank create mode tab with no columns', () => {
    initCreateTab()
    expect(useTableDesignerStore.getState().tabs['tab-1'].isDirty).toBe(false)
  })

  it('isDirty is true in create mode after adding a column', () => {
    initCreateTab()
    useTableDesignerStore.getState().addColumn('tab-1')
    expect(useTableDesignerStore.getState().tabs['tab-1'].isDirty).toBe(true)
  })

  it('isDirty is true in create mode after adding an index', () => {
    initCreateTab()
    useTableDesignerStore.getState().addIndex('tab-1')
    expect(useTableDesignerStore.getState().tabs['tab-1'].isDirty).toBe(true)
  })

  it('isDirty is true in create mode after adding a FK', () => {
    initCreateTab()
    useTableDesignerStore.getState().addForeignKey('tab-1')
    expect(useTableDesignerStore.getState().tabs['tab-1'].isDirty).toBe(true)
  })

  it('isDirty is true in alter mode after updating a column field', () => {
    seedAlterTab()
    useTableDesignerStore
      .getState()
      .updateColumn('tab-1', { index: 1, field: 'comment', value: 'changed' })
    expect(useTableDesignerStore.getState().tabs['tab-1'].isDirty).toBe(true)
  })

  it('isDirty is false after discardChanges in alter mode', () => {
    seedAlterTab()
    useTableDesignerStore
      .getState()
      .updateColumn('tab-1', { index: 1, field: 'comment', value: 'changed' })
    useTableDesignerStore.getState().discardChanges('tab-1')
    expect(useTableDesignerStore.getState().tabs['tab-1'].isDirty).toBe(false)
  })

  it('isDirty is false after discardChanges in create mode', () => {
    initCreateTab()
    useTableDesignerStore.getState().addColumn('tab-1')
    useTableDesignerStore.getState().discardChanges('tab-1')
    expect(useTableDesignerStore.getState().tabs['tab-1'].isDirty).toBe(false)
  })

  it('markClean sets isDirty to false', () => {
    seedAlterTab()
    useTableDesignerStore
      .getState()
      .updateColumn('tab-1', { index: 1, field: 'comment', value: 'changed' })
    useTableDesignerStore.getState().markClean('tab-1')
    expect(useTableDesignerStore.getState().tabs['tab-1'].isDirty).toBe(false)
  })
})

describe('useTableDesignerStore — column operations', () => {
  it('addColumn appends a new blank column', () => {
    initCreateTab()
    useTableDesignerStore.getState().addColumn('tab-1')

    const columns = useTableDesignerStore.getState().tabs['tab-1'].currentSchema.columns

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
      .updateColumn('tab-1', { index: 0, field: 'typeModifier', value: 'UNSIGNED' })
    useTableDesignerStore
      .getState()
      .updateColumn('tab-1', { index: 0, field: 'type', value: 'TINYINT' })

    const column = useTableDesignerStore.getState().tabs['tab-1'].currentSchema.columns[0]
    expect(column?.length).toBe('4')
    expect(column?.typeModifier).toBe('UNSIGNED')

    useTableDesignerStore
      .getState()
      .updateColumn('tab-1', { index: 0, field: 'type', value: 'VARCHAR' })
    const varcharColumn = useTableDesignerStore.getState().tabs['tab-1'].currentSchema.columns[0]
    expect(varcharColumn?.length).toBe('255')
    expect(varcharColumn?.typeModifier).toBe('')
  })

  it('type changes preserve compatible non-signed modifiers', () => {
    seedAlterTab()

    useTableDesignerStore
      .getState()
      .updateColumn('tab-1', { index: 0, field: 'typeModifier', value: 'UNSIGNED ZEROFILL' })
    useTableDesignerStore
      .getState()
      .updateColumn('tab-1', { index: 0, field: 'type', value: 'INT' })
    expect(
      useTableDesignerStore.getState().tabs['tab-1'].currentSchema.columns[0]?.typeModifier
    ).toBe('UNSIGNED ZEROFILL')

    useTableDesignerStore
      .getState()
      .updateColumn('tab-1', { index: 1, field: 'type', value: 'CHAR' })
    useTableDesignerStore
      .getState()
      .updateColumn('tab-1', { index: 1, field: 'typeModifier', value: 'BINARY' })
    useTableDesignerStore
      .getState()
      .updateColumn('tab-1', { index: 1, field: 'type', value: 'CHAR' })
    expect(
      useTableDesignerStore.getState().tabs['tab-1'].currentSchema.columns[1]?.typeModifier
    ).toBe('BINARY')
  })

  it('length updates are clamped to the selected type maximum', () => {
    seedAlterTab()

    useTableDesignerStore
      .getState()
      .updateColumn('tab-1', { index: 0, field: 'type', value: 'TINYINT' })
    useTableDesignerStore
      .getState()
      .updateColumn('tab-1', { index: 0, field: 'length', value: '255' })

    expect(useTableDesignerStore.getState().tabs['tab-1'].currentSchema.columns[0]?.length).toBe(
      '4'
    )
  })

  it('deleteColumn removes the column at given index', () => {
    seedAlterTab()
    useTableDesignerStore.getState().deleteColumn('tab-1', 1)
    expect(
      useTableDesignerStore
        .getState()
        .tabs['tab-1'].currentSchema.columns.map((column) => column.name)
    ).toEqual(['id', 'role_id'])
  })

  it('deleteColumn removes index entries that referenced the deleted column', () => {
    seedAlterTab()
    useTableDesignerStore.getState().deleteColumn('tab-1', 2)

    expect(useTableDesignerStore.getState().tabs['tab-1'].currentSchema.indexes).toEqual([
      { name: 'PRIMARY', indexType: 'PRIMARY', columns: ['id'] },
      { name: 'idx_email', indexType: 'UNIQUE', columns: ['email'] },
    ])
  })

  it('deleteColumn removes FK entries where sourceColumn matches', () => {
    seedAlterTab()
    useTableDesignerStore.getState().deleteColumn('tab-1', 2)
    expect(useTableDesignerStore.getState().tabs['tab-1'].currentSchema.foreignKeys).toEqual([])
  })

  it('reorderColumn moves column from one index to another', () => {
    seedAlterTab()
    useTableDesignerStore.getState().reorderColumn('tab-1', 2, 1)

    expect(
      useTableDesignerStore
        .getState()
        .tabs['tab-1'].currentSchema.columns.map((column) => column.name)
    ).toEqual(['id', 'role_id', 'email'])
  })

  it('updateColumn with name field updates index columns and FK sourceColumn references', () => {
    seedAlterTab()
    useTableDesignerStore
      .getState()
      .updateColumn('tab-1', { index: 2, field: 'name', value: 'account_role_id' })

    const tab = useTableDesignerStore.getState().tabs['tab-1']
    expect(
      tab.currentSchema.indexes.find((index) => index.name === 'idx_role_id')?.columns
    ).toEqual(['account_role_id'])
    expect(tab.currentSchema.foreignKeys[0]?.sourceColumn).toBe('account_role_id')
  })

  it('updateColumn sets validationErrors for empty name', () => {
    seedAlterTab()
    useTableDesignerStore.getState().updateColumn('tab-1', { index: 1, field: 'name', value: '' })
    expect(useTableDesignerStore.getState().tabs['tab-1'].validationErrors['columns.1.name']).toBe(
      'Column name is required'
    )
  })

  it('updateColumn sets validationErrors for duplicate name', () => {
    seedAlterTab()
    useTableDesignerStore.getState().updateColumn('tab-1', { index: 1, field: 'name', value: 'id' })
    expect(useTableDesignerStore.getState().tabs['tab-1'].validationErrors['columns.1.name']).toBe(
      'Duplicate column name'
    )
  })

  it('updateColumn clears validationErrors when name becomes valid', () => {
    seedAlterTab()
    useTableDesignerStore.getState().updateColumn('tab-1', { index: 1, field: 'name', value: '' })
    useTableDesignerStore
      .getState()
      .updateColumn('tab-1', { index: 1, field: 'name', value: 'email_address' })
    expect(
      useTableDesignerStore.getState().tabs['tab-1'].validationErrors['columns.1.name']
    ).toBeUndefined()
  })
})

describe('useTableDesignerStore — table name', () => {
  it('updateTableName sets currentSchema.tableName and schedules DDL regen', async () => {
    initCreateTab()
    useTableDesignerStore.getState().updateTableName('tab-1', 'audit_log')

    expect(useTableDesignerStore.getState().tabs['tab-1'].currentSchema.tableName).toBe('audit_log')
    expect(getGenerateDdlCalls()).toHaveLength(0)

    await vi.advanceTimersByTimeAsync(300)
    expect(getGenerateDdlCalls()).toHaveLength(1)
  })

  it('updateTableName sets validationErrors.tableName when name is empty', () => {
    initCreateTab()
    useTableDesignerStore.getState().updateTableName('tab-1', '')
    expect(useTableDesignerStore.getState().tabs['tab-1'].validationErrors.tableName).toBe(
      'Table name is required'
    )
  })

  it('updateTableName clears validationErrors.tableName when name is non-empty', () => {
    initCreateTab()
    useTableDesignerStore.getState().updateTableName('tab-1', '')
    useTableDesignerStore.getState().updateTableName('tab-1', 'audit_log')
    expect(
      useTableDesignerStore.getState().tabs['tab-1'].validationErrors.tableName
    ).toBeUndefined()
  })
})

describe('useTableDesignerStore — index operations', () => {
  it('addIndex appends a new blank index', () => {
    initCreateTab()
    useTableDesignerStore.getState().addIndex('tab-1')
    expect(useTableDesignerStore.getState().tabs['tab-1'].currentSchema.indexes[0]).toEqual({
      name: '',
      indexType: 'INDEX',
      columns: [],
    })
  })

  it('deleteIndex removes the index at given index', () => {
    seedAlterTab()
    useTableDesignerStore.getState().deleteIndex('tab-1', 1)
    expect(
      useTableDesignerStore
        .getState()
        .tabs['tab-1'].currentSchema.indexes.map((index) => index.name)
    ).toEqual(['PRIMARY', 'idx_role_id'])
  })

  it('updateIndex updates a field on the index', () => {
    seedAlterTab()
    useTableDesignerStore
      .getState()
      .updateIndex('tab-1', { index: 1, field: 'name', value: 'uniq_email' })
    expect(useTableDesignerStore.getState().tabs['tab-1'].currentSchema.indexes[1]?.name).toBe(
      'uniq_email'
    )
  })

  it('addIndex followed by updateIndex with duplicate name sets validationErrors', () => {
    seedAlterTab()
    useTableDesignerStore.getState().addIndex('tab-1')
    useTableDesignerStore
      .getState()
      .updateIndex('tab-1', { index: 3, field: 'name', value: 'idx_email' })

    expect(useTableDesignerStore.getState().tabs['tab-1'].validationErrors['indexes.1.name']).toBe(
      'Duplicate index name'
    )
    expect(useTableDesignerStore.getState().tabs['tab-1'].validationErrors['indexes.3.name']).toBe(
      'Duplicate index name'
    )
  })

  it('updateIndex with zero columns sets validationErrors', () => {
    seedAlterTab()
    useTableDesignerStore.getState().updateIndex('tab-1', { index: 1, field: 'columns', value: [] })

    expect(
      useTableDesignerStore.getState().tabs['tab-1'].validationErrors['indexes.1.columns']
    ).toBe('At least one column required')
  })
})

describe('useTableDesignerStore — FK operations', () => {
  it('addForeignKey appends a new blank FK', () => {
    initCreateTab()
    useTableDesignerStore.getState().addForeignKey('tab-1')
    expect(useTableDesignerStore.getState().tabs['tab-1'].currentSchema.foreignKeys[0]).toEqual({
      name: '',
      sourceColumn: '',
      referencedDatabase: 'app_db',
      referencedTable: '',
      referencedColumn: '',
      onDelete: 'NO ACTION',
      onUpdate: 'NO ACTION',
      isComposite: false,
    })
  })

  it('deleteForeignKey removes the FK at given index', () => {
    seedAlterTab()
    useTableDesignerStore.getState().deleteForeignKey('tab-1', 0)
    expect(useTableDesignerStore.getState().tabs['tab-1'].currentSchema.foreignKeys).toEqual([])
  })
})

describe('useTableDesignerStore — properties', () => {
  it('updateProperties updates a property field', () => {
    initCreateTab()
    useTableDesignerStore.getState().updateProperties('tab-1', 'comment', 'logs table')
    expect(useTableDesignerStore.getState().tabs['tab-1'].currentSchema.properties.comment).toBe(
      'logs table'
    )
  })
})

describe('useTableDesignerStore — debounce', () => {
  it('updateColumn triggers exactly 1 regenerateDdl call after 300ms debounce when called 5 times rapidly', async () => {
    seedAlterTab('debounce-tab')
    ipc.reset()
    registerTableDesignerIpc()

    for (let i = 0; i < 5; i += 1) {
      useTableDesignerStore
        .getState()
        .updateColumn('debounce-tab', { index: 1, field: 'comment', value: `comment-${i}` })
    }

    expect(getGenerateDdlCalls()).toHaveLength(0)

    await vi.advanceTimersByTimeAsync(300)

    expect(getGenerateDdlCalls()).toHaveLength(1)
  })
})

describe('useTableDesignerStore — discardChanges', () => {
  it('discardChanges in create mode resets tableName to empty string', () => {
    initCreateTab()
    useTableDesignerStore.getState().updateTableName('tab-1', 'scratch_table')
    useTableDesignerStore.getState().discardChanges('tab-1')
    expect(useTableDesignerStore.getState().tabs['tab-1'].currentSchema.tableName).toBe('')
  })

  it('discardChanges clears validationErrors', () => {
    initCreateTab()
    useTableDesignerStore.getState().updateTableName('tab-1', '')
    useTableDesignerStore.getState().discardChanges('tab-1')
    expect(useTableDesignerStore.getState().tabs['tab-1'].validationErrors).toEqual({})
  })

  it('discardChanges clears ddlWarnings', () => {
    initCreateTab()
    useTableDesignerStore.setState((state) => ({
      tabs: {
        ...state.tabs,
        'tab-1': {
          ...state.tabs['tab-1'],
          ddlWarnings: ['warning'],
        },
      },
    }))
    useTableDesignerStore.getState().discardChanges('tab-1')
    expect(useTableDesignerStore.getState().tabs['tab-1'].ddlWarnings).toEqual([])
  })

  it('discardChanges triggers DDL regeneration', async () => {
    seedAlterTab()
    useTableDesignerStore.setState((state) => ({
      tabs: {
        ...state.tabs,
        'tab-1': {
          ...state.tabs['tab-1'],
          ddl: 'STALE SQL',
          ddlError: 'stale error',
          isDdlLoading: false,
        },
      },
    }))

    ipc.reset()
    registerTableDesignerIpc()
    useTableDesignerStore.getState().discardChanges('tab-1')

    expect(useTableDesignerStore.getState().tabs['tab-1'].ddl).toBe('')
    expect(useTableDesignerStore.getState().tabs['tab-1'].ddlError).toBeNull()
    expect(useTableDesignerStore.getState().tabs['tab-1'].isDdlLoading).toBe(true)

    await vi.runAllTimersAsync()
    await Promise.resolve()

    expect(getGenerateDdlCalls()).toHaveLength(1)
  })
})

describe('useTableDesignerStore — cleanupTab', () => {
  it('cleanupTab removes tab from store', () => {
    initCreateTab()
    useTableDesignerStore.getState().cleanupTab('tab-1')
    expect(useTableDesignerStore.getState().tabs['tab-1']).toBeUndefined()
  })
})

describe('useTableDesignerStore — navigation action', () => {
  it('clearNavigationAction drops a pending navigation action', () => {
    initCreateTab()
    useTableDesignerStore.getState().requestNavigationAction('tab-1', () => undefined)
    expect(useTableDesignerStore.getState().tabs['tab-1'].pendingNavigationAction).not.toBeNull()
    useTableDesignerStore.getState().clearNavigationAction('tab-1')
    expect(useTableDesignerStore.getState().tabs['tab-1'].pendingNavigationAction).toBeNull()
  })
})

describe('useTableDesignerStore — updateTabContext', () => {
  it('updateTabContext updates mode and objectName without affecting other state', () => {
    initCreateTab()
    useTableDesignerStore.getState().updateTableName('tab-1', 'draft_table')
    useTableDesignerStore.getState().updateTabContext('tab-1', {
      mode: 'alter',
      objectName: 'draft_table',
    })

    const tab = useTableDesignerStore.getState().tabs['tab-1']
    expect(tab.mode).toBe('alter')
    expect(tab.objectName).toBe('draft_table')
    expect(tab.currentSchema.tableName).toBe('draft_table')
  })
})

describe('useTableDesignerStore — loadSchema', () => {
  it('loadSchema in alter mode calls loadTableForDesigner with correct args', async () => {
    initAlterTab('load-tab')
    await useTableDesignerStore.getState().loadSchema('load-tab')

    expect(ipc.payloads('load_table_for_designer')).toEqual([
      {
        connectionId: 'conn-1',
        database: 'app_db',
        tableName: 'users',
      },
    ])
  })

  it('loadSchema on success sets originalSchema and currentSchema', async () => {
    initAlterTab('load-tab')
    await useTableDesignerStore.getState().loadSchema('load-tab')

    const tab = useTableDesignerStore.getState().tabs['load-tab']
    expect(tab.originalSchema).toEqual(loadedSchema)
    expect(tab.currentSchema).toEqual(loadedSchema)
    expect(tab.isDirty).toBe(false)
  })

  it('loadSchema restores default integer display lengths when metadata omits them', async () => {
    const schemaWithoutIntegerLengths = clone(loadedSchema)
    schemaWithoutIntegerLengths.columns[0]!.length = ''
    schemaWithoutIntegerLengths.columns[2]!.length = ''
    loadTableForDesignerImpl = () => schemaWithoutIntegerLengths
    generateTableDdlImpl = () => ({ ddl: '', warnings: [] })

    initAlterTab('load-tab')
    await useTableDesignerStore.getState().loadSchema('load-tab')

    const tab = useTableDesignerStore.getState().tabs['load-tab']
    expect(tab.originalSchema?.columns[0]?.length).toBe('11')
    expect(tab.currentSchema.columns[0]?.length).toBe('11')
    expect(tab.originalSchema?.columns[2]?.length).toBe('11')
    expect(tab.currentSchema.columns[2]?.length).toBe('11')
    expect(tab.isDirty).toBe(false)
  })

  it('loadSchema on error sets loadError', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      loadTableForDesignerImpl = () => {
        throw new Error('Load failed')
      }
      initAlterTab('load-tab')

      await useTableDesignerStore.getState().loadSchema('load-tab')

      expect(useTableDesignerStore.getState().tabs['load-tab'].loadError).toBe('Load failed')
    } finally {
      errSpy.mockRestore()
    }
  })
})

describe('useTableDesignerStore — regenerateDdl', () => {
  it('regenerateDdl calls generateTableDdl IPC', async () => {
    initCreateTab()
    useTableDesignerStore.getState().updateTableName('tab-1', 'users')
    await useTableDesignerStore.getState().regenerateDdl('tab-1')

    expect(getGenerateDdlCalls()).toEqual([
      {
        request: {
          originalSchema: null,
          currentSchema: {
            tableName: 'users',
            columns: [],
            indexes: [],
            foreignKeys: [],
            properties: defaultProperties(),
          },
          database: 'app_db',
          mode: 'create',
        },
      },
    ])
  })

  it('regenerateDdl sets ddl on success', async () => {
    initCreateTab()
    useTableDesignerStore.getState().updateTableName('tab-1', 'users')
    await useTableDesignerStore.getState().regenerateDdl('tab-1')
    expect(useTableDesignerStore.getState().tabs['tab-1'].ddl).toBe('CREATE TABLE users (...);')
  })

  it('regenerateDdl skips IPC and clears preview for blank create drafts', async () => {
    initCreateTab()
    useTableDesignerStore.setState((state) => ({
      tabs: {
        ...state.tabs,
        'tab-1': {
          ...state.tabs['tab-1'],
          ddl: 'STALE SQL',
          ddlWarnings: ['stale warning'],
          ddlError: 'stale error',
          validationErrors: { tableName: 'Table name is required' },
        },
      },
    }))
    ipc.reset()
    registerTableDesignerIpc()

    await useTableDesignerStore.getState().regenerateDdl('tab-1')

    expect(getGenerateDdlCalls()).toHaveLength(0)
    expect(useTableDesignerStore.getState().tabs['tab-1'].ddl).toBe('')
    expect(useTableDesignerStore.getState().tabs['tab-1'].ddlWarnings).toEqual([])
    expect(useTableDesignerStore.getState().tabs['tab-1'].ddlError).toBeNull()
  })

  it('regenerateDdl sets ddlError on failure', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      initCreateTab()
      useTableDesignerStore.getState().updateTableName('tab-1', 'users')
      useTableDesignerStore.setState((state) => ({
        tabs: {
          ...state.tabs,
          'tab-1': {
            ...state.tabs['tab-1'],
            ddl: 'STALE SQL',
            ddlWarnings: ['stale warning'],
          },
        },
      }))
      generateTableDdlImpl = () => {
        throw new Error('DDL failed')
      }

      await useTableDesignerStore.getState().regenerateDdl('tab-1')

      expect(useTableDesignerStore.getState().tabs['tab-1'].ddl).toBe('')
      expect(useTableDesignerStore.getState().tabs['tab-1'].ddlWarnings).toEqual([])
      expect(useTableDesignerStore.getState().tabs['tab-1'].ddlError).toBe('DDL failed')
    } finally {
      errSpy.mockRestore()
    }
  })

  it('regenerateDdl ignores stale async responses from older requests', async () => {
    initCreateTab()
    useTableDesignerStore.getState().updateTableName('tab-1', 'users')

    const first = deferred<{ ddl: string; warnings: string[] }>()
    const second = deferred<{ ddl: string; warnings: string[] }>()

    let callIndex = 0
    generateTableDdlImpl = () => {
      callIndex += 1
      return callIndex === 1 ? first.promise : second.promise
    }

    const firstRun = useTableDesignerStore.getState().regenerateDdl('tab-1')
    const secondRun = useTableDesignerStore.getState().regenerateDdl('tab-1')

    second.resolve({ ddl: 'NEW SQL', warnings: ['new warning'] })
    await secondRun

    first.resolve({ ddl: 'OLD SQL', warnings: ['old warning'] })
    await firstRun

    expect(useTableDesignerStore.getState().tabs['tab-1'].ddl).toBe('NEW SQL')
    expect(useTableDesignerStore.getState().tabs['tab-1'].ddlWarnings).toEqual(['new warning'])
  })

  it('schema edits invalidate older in-flight DDL responses before debounce completes', async () => {
    initCreateTab()
    useTableDesignerStore.getState().updateTableName('tab-1', 'users')

    const first = deferred<{ ddl: string; warnings: string[] }>()
    generateTableDdlImpl = () => first.promise

    const firstRun = useTableDesignerStore.getState().regenerateDdl('tab-1')
    useTableDesignerStore.getState().updateTableName('tab-1', 'users_v2')

    first.resolve({ ddl: 'OLD SQL', warnings: ['old warning'] })
    await firstRun

    expect(useTableDesignerStore.getState().tabs['tab-1'].ddl).toBe('')
    expect(useTableDesignerStore.getState().tabs['tab-1'].ddlWarnings).toEqual([])
  })
})
