import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { silenceConsole } from '../../helpers/console-test-utils'
import { useTableDesignerStore } from '../../../stores/table-designer-store'
import type { TableDesignerSchema } from '../../../types/schema'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import {
  CREATE_AUDIT_LOG_DDL_REQUEST,
  DDL_DEBOUNCE_MS,
  DEFAULT_NEW_COLUMN,
  DEFAULT_TABLE_PROPERTIES,
  INT_DISPLAY_LENGTH,
  LOADED_USERS_SCHEMA,
  RAPID_EDIT_COUNT,
  ROLE_ID_COLUMN_INDEX,
  TINYINT_DISPLAY_LENGTH,
  VARCHAR_DEFAULT_LENGTH,
  alterUsersDdlRequest,
  usersSchemaWithEmailComment,
} from './store.fixtures'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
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

function initCreateTab(tabId = TEST_TAB_ID) {
  useTableDesignerStore.getState().initTab(tabId, {
    mode: 'create',
    connectionId: TEST_CONNECTION_ID,
    databaseName: 'app_db',
    objectName: '__new_table__',
  })
}

function initAlterTab(tabId = TEST_TAB_ID) {
  useTableDesignerStore.getState().initTab(tabId, {
    mode: 'alter',
    connectionId: TEST_CONNECTION_ID,
    databaseName: 'app_db',
    objectName: 'users',
  })
}

function seedAlterTab(tabId = TEST_TAB_ID) {
  initAlterTab(tabId)
  useTableDesignerStore.setState((state) => ({
    tabs: {
      ...state.tabs,
      [tabId]: {
        ...state.tabs[tabId],
        originalSchema: clone(LOADED_USERS_SCHEMA),
        currentSchema: clone(LOADED_USERS_SCHEMA),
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

  for (const tabId of [TEST_TAB_ID, 'tab-2', 'debounce-tab', 'load-tab']) {
    useTableDesignerStore.getState().cleanupTab(tabId)
  }

  useTableDesignerStore.setState({ tabs: {} })
  loadTableForDesignerImpl = () => clone(LOADED_USERS_SCHEMA)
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

    const tab = useTableDesignerStore.getState().tabs[TEST_TAB_ID]
    expect(tab.connectionId).toBe(TEST_CONNECTION_ID)
    expect(tab.databaseName).toBe('app_db')
    expect(tab.objectName).toBe('users')
    expect(tab.mode).toBe('alter')
    expect(tab.originalSchema).toBeNull()
    expect(tab.currentSchema).toEqual({
      tableName: '',
      columns: [],
      indexes: [],
      foreignKeys: [],
      properties: DEFAULT_TABLE_PROPERTIES,
    })
    expect(tab.isDirty).toBe(false)
    expect(tab.selectedSubTab).toBe('columns')
  })

  it('initTab creates tab state with empty schema in create mode', () => {
    initCreateTab()

    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].currentSchema).toEqual({
      tableName: '',
      columns: [],
      indexes: [],
      foreignKeys: [],
      properties: DEFAULT_TABLE_PROPERTIES,
    })
  })

  it('initTab is idempotent — does not overwrite existing tab state', () => {
    initCreateTab()
    useTableDesignerStore.getState().addColumn(TEST_TAB_ID)

    useTableDesignerStore.getState().initTab(TEST_TAB_ID, {
      mode: 'alter',
      connectionId: 'conn-2',
      databaseName: 'other_db',
      objectName: 'other_table',
    })

    const tab = useTableDesignerStore.getState().tabs[TEST_TAB_ID]
    expect(tab.connectionId).toBe(TEST_CONNECTION_ID)
    expect(tab.mode).toBe('create')
    expect(tab.currentSchema.columns).toEqual([DEFAULT_NEW_COLUMN])
  })
})

describe('useTableDesignerStore — isDirty', () => {
  it('isDirty is false for a blank create mode tab with no columns', () => {
    initCreateTab()
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].isDirty).toBe(false)
  })

  it('isDirty is true in create mode after adding a column', () => {
    initCreateTab()
    useTableDesignerStore.getState().addColumn(TEST_TAB_ID)
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].isDirty).toBe(true)
  })

  it('isDirty is true in create mode after adding an index', () => {
    initCreateTab()
    useTableDesignerStore.getState().addIndex(TEST_TAB_ID)
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].isDirty).toBe(true)
  })

  it('isDirty is true in create mode after adding a FK', () => {
    initCreateTab()
    useTableDesignerStore.getState().addForeignKey(TEST_TAB_ID)
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].isDirty).toBe(true)
  })

  it('isDirty is true in alter mode after updating a column field', () => {
    seedAlterTab()
    useTableDesignerStore
      .getState()
      .updateColumn(TEST_TAB_ID, { index: 1, field: 'comment', value: 'changed' })
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].isDirty).toBe(true)
  })

  it('isDirty is false after discardChanges in alter mode', () => {
    seedAlterTab()
    useTableDesignerStore
      .getState()
      .updateColumn(TEST_TAB_ID, { index: 1, field: 'comment', value: 'changed' })
    useTableDesignerStore.getState().discardChanges(TEST_TAB_ID)
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].isDirty).toBe(false)
  })

  it('isDirty is false after discardChanges in create mode', () => {
    initCreateTab()
    useTableDesignerStore.getState().addColumn(TEST_TAB_ID)
    useTableDesignerStore.getState().discardChanges(TEST_TAB_ID)
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].isDirty).toBe(false)
  })

  it('markClean sets isDirty to false', () => {
    seedAlterTab()
    useTableDesignerStore
      .getState()
      .updateColumn(TEST_TAB_ID, { index: 1, field: 'comment', value: 'changed' })
    useTableDesignerStore.getState().markClean(TEST_TAB_ID)
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].isDirty).toBe(false)
  })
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
    useTableDesignerStore
      .getState()
      .updateColumn(TEST_TAB_ID, { index: 2, field: 'name', value: 'account_role_id' })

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
    seedAlterTab()
    useTableDesignerStore.getState().addIndex(TEST_TAB_ID)
    useTableDesignerStore
      .getState()
      .updateIndex(TEST_TAB_ID, { index: 3, field: 'name', value: 'idx_email' })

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

describe('useTableDesignerStore — debounce', () => {
  it('updateColumn triggers exactly 1 regenerateDdl call after 300ms debounce when called 5 times rapidly', async () => {
    seedAlterTab('debounce-tab')
    ipc.reset()
    registerTableDesignerIpc()

    for (let editIndex = 0; editIndex < RAPID_EDIT_COUNT; editIndex += 1) {
      useTableDesignerStore.getState().updateColumn('debounce-tab', {
        index: 1,
        field: 'comment',
        value: `comment-${editIndex}`,
      })
    }

    expect(getGenerateDdlCalls()).toEqual([])

    await vi.advanceTimersByTimeAsync(DDL_DEBOUNCE_MS)

    const lastComment = `comment-${RAPID_EDIT_COUNT - 1}`
    expect(getGenerateDdlCalls()).toEqual([
      alterUsersDdlRequest(usersSchemaWithEmailComment(lastComment)),
    ])
  })
})

describe('useTableDesignerStore — discardChanges', () => {
  it('discardChanges in create mode resets tableName to empty string', () => {
    initCreateTab()
    useTableDesignerStore.getState().updateTableName(TEST_TAB_ID, 'scratch_table')
    useTableDesignerStore.getState().discardChanges(TEST_TAB_ID)
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].currentSchema.tableName).toBe('')
  })

  it('discardChanges clears validationErrors', () => {
    initCreateTab()
    useTableDesignerStore.getState().updateTableName(TEST_TAB_ID, '')
    useTableDesignerStore.getState().discardChanges(TEST_TAB_ID)
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].validationErrors).toEqual({})
  })

  it('discardChanges clears ddlWarnings', () => {
    initCreateTab()
    useTableDesignerStore.setState((state) => ({
      tabs: {
        ...state.tabs,
        [TEST_TAB_ID]: {
          ...state.tabs[TEST_TAB_ID],
          ddlWarnings: ['warning'],
        },
      },
    }))
    useTableDesignerStore.getState().discardChanges(TEST_TAB_ID)
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].ddlWarnings).toEqual([])
  })

  it('discardChanges triggers DDL regeneration', async () => {
    seedAlterTab()
    useTableDesignerStore.setState((state) => ({
      tabs: {
        ...state.tabs,
        [TEST_TAB_ID]: {
          ...state.tabs[TEST_TAB_ID],
          ddl: 'STALE SQL',
          ddlError: 'stale error',
          isDdlLoading: false,
        },
      },
    }))

    ipc.reset()
    registerTableDesignerIpc()
    useTableDesignerStore.getState().discardChanges(TEST_TAB_ID)

    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].ddl).toBe('')
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].ddlError).toBeNull()
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].isDdlLoading).toBe(true)

    await vi.runAllTimersAsync()
    await Promise.resolve()

    expect(getGenerateDdlCalls()).toEqual([alterUsersDdlRequest(LOADED_USERS_SCHEMA)])
  })
})

describe('useTableDesignerStore — cleanupTab', () => {
  it('cleanupTab removes tab from store', () => {
    initCreateTab()
    useTableDesignerStore.getState().cleanupTab(TEST_TAB_ID)
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID]).toBeUndefined()
  })
})

describe('useTableDesignerStore — navigation action', () => {
  it('clearNavigationAction drops a pending navigation action', () => {
    initCreateTab()
    useTableDesignerStore.getState().requestNavigationAction(TEST_TAB_ID, () => undefined)
    expect(
      useTableDesignerStore.getState().tabs[TEST_TAB_ID].pendingNavigationAction
    ).not.toBeNull()
    useTableDesignerStore.getState().clearNavigationAction(TEST_TAB_ID)
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].pendingNavigationAction).toBeNull()
  })
})

describe('useTableDesignerStore — updateTabContext', () => {
  it('updateTabContext updates mode and objectName without affecting other state', () => {
    initCreateTab()
    useTableDesignerStore.getState().updateTableName(TEST_TAB_ID, 'draft_table')
    useTableDesignerStore.getState().updateTabContext(TEST_TAB_ID, {
      mode: 'alter',
      objectName: 'draft_table',
    })

    const tab = useTableDesignerStore.getState().tabs[TEST_TAB_ID]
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
        connectionId: TEST_CONNECTION_ID,
        database: 'app_db',
        tableName: 'users',
      },
    ])
  })

  it('loadSchema on success sets originalSchema and currentSchema', async () => {
    initAlterTab('load-tab')
    await useTableDesignerStore.getState().loadSchema('load-tab')

    const tab = useTableDesignerStore.getState().tabs['load-tab']
    expect(tab.originalSchema).toEqual(LOADED_USERS_SCHEMA)
    expect(tab.currentSchema).toEqual(LOADED_USERS_SCHEMA)
    expect(tab.isDirty).toBe(false)
  })

  it('loadSchema restores default integer display lengths when metadata omits them', async () => {
    const schemaWithoutIntegerLengths = clone(LOADED_USERS_SCHEMA)
    schemaWithoutIntegerLengths.columns[0].length = ''
    schemaWithoutIntegerLengths.columns[ROLE_ID_COLUMN_INDEX].length = ''
    loadTableForDesignerImpl = () => schemaWithoutIntegerLengths
    generateTableDdlImpl = () => ({ ddl: '', warnings: [] })

    initAlterTab('load-tab')
    await useTableDesignerStore.getState().loadSchema('load-tab')

    const tab = useTableDesignerStore.getState().tabs['load-tab']
    const intLength = { length: INT_DISPLAY_LENGTH }
    expect(tab.originalSchema?.columns[0]).toMatchObject(intLength)
    expect(tab.currentSchema.columns[0]).toMatchObject(intLength)
    expect(tab.originalSchema?.columns[ROLE_ID_COLUMN_INDEX]).toMatchObject(intLength)
    expect(tab.currentSchema.columns[ROLE_ID_COLUMN_INDEX]).toMatchObject(intLength)
    expect(tab.isDirty).toBe(false)
  })

  it('loadSchema on error sets loadError', async () => {
    silenceConsole('error')
    loadTableForDesignerImpl = () => {
      throw new Error('Load failed')
    }
    initAlterTab('load-tab')

    await useTableDesignerStore.getState().loadSchema('load-tab')

    expect(useTableDesignerStore.getState().tabs['load-tab'].loadError).toBe('Load failed')
  })
})

describe('useTableDesignerStore — regenerateDdl', () => {
  it('regenerateDdl calls generateTableDdl IPC', async () => {
    initCreateTab()
    useTableDesignerStore.getState().updateTableName(TEST_TAB_ID, 'users')
    await useTableDesignerStore.getState().regenerateDdl(TEST_TAB_ID)

    expect(getGenerateDdlCalls()).toEqual([
      {
        request: {
          originalSchema: null,
          currentSchema: {
            tableName: 'users',
            columns: [],
            indexes: [],
            foreignKeys: [],
            properties: DEFAULT_TABLE_PROPERTIES,
          },
          database: 'app_db',
          mode: 'create',
        },
      },
    ])
  })

  it('regenerateDdl sets ddl on success', async () => {
    initCreateTab()
    useTableDesignerStore.getState().updateTableName(TEST_TAB_ID, 'users')
    await useTableDesignerStore.getState().regenerateDdl(TEST_TAB_ID)
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].ddl).toBe('CREATE TABLE users (...);')
  })

  it('regenerateDdl skips IPC and clears preview for blank create drafts', async () => {
    initCreateTab()
    useTableDesignerStore.setState((state) => ({
      tabs: {
        ...state.tabs,
        [TEST_TAB_ID]: {
          ...state.tabs[TEST_TAB_ID],
          ddl: 'STALE SQL',
          ddlWarnings: ['stale warning'],
          ddlError: 'stale error',
          validationErrors: { tableName: 'Table name is required' },
        },
      },
    }))
    ipc.reset()
    registerTableDesignerIpc()

    await useTableDesignerStore.getState().regenerateDdl(TEST_TAB_ID)

    expect(getGenerateDdlCalls()).toEqual([])
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].ddl).toBe('')
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].ddlWarnings).toEqual([])
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].ddlError).toBeNull()
  })

  it('regenerateDdl sets ddlError on failure', async () => {
    silenceConsole('error')
    initCreateTab()
    useTableDesignerStore.getState().updateTableName(TEST_TAB_ID, 'users')
    useTableDesignerStore.setState((state) => ({
      tabs: {
        ...state.tabs,
        [TEST_TAB_ID]: {
          ...state.tabs[TEST_TAB_ID],
          ddl: 'STALE SQL',
          ddlWarnings: ['stale warning'],
        },
      },
    }))
    generateTableDdlImpl = () => {
      throw new Error('DDL failed')
    }

    await useTableDesignerStore.getState().regenerateDdl(TEST_TAB_ID)

    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].ddl).toBe('')
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].ddlWarnings).toEqual([])
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].ddlError).toBe('DDL failed')
  })

  it('regenerateDdl ignores stale async responses from older requests', async () => {
    initCreateTab()
    useTableDesignerStore.getState().updateTableName(TEST_TAB_ID, 'users')

    const first = deferred<{ ddl: string; warnings: string[] }>()
    const second = deferred<{ ddl: string; warnings: string[] }>()

    let callIndex = 0
    generateTableDdlImpl = () => {
      callIndex += 1
      return callIndex === 1 ? first.promise : second.promise
    }

    const firstRun = useTableDesignerStore.getState().regenerateDdl(TEST_TAB_ID)
    const secondRun = useTableDesignerStore.getState().regenerateDdl(TEST_TAB_ID)

    second.resolve({ ddl: 'NEW SQL', warnings: ['new warning'] })
    await secondRun

    first.resolve({ ddl: 'OLD SQL', warnings: ['old warning'] })
    await firstRun

    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].ddl).toBe('NEW SQL')
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].ddlWarnings).toEqual(['new warning'])
  })

  it('schema edits invalidate older in-flight DDL responses before debounce completes', async () => {
    initCreateTab()
    useTableDesignerStore.getState().updateTableName(TEST_TAB_ID, 'users')

    const first = deferred<{ ddl: string; warnings: string[] }>()
    generateTableDdlImpl = () => first.promise

    const firstRun = useTableDesignerStore.getState().regenerateDdl(TEST_TAB_ID)
    useTableDesignerStore.getState().updateTableName(TEST_TAB_ID, 'users_v2')

    first.resolve({ ddl: 'OLD SQL', warnings: ['old warning'] })
    await firstRun

    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].ddl).toBe('')
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].ddlWarnings).toEqual([])
  })
})
