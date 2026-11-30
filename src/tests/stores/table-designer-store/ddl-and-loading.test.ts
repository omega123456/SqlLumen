import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { silenceConsole } from '../../helpers/console-test-utils'
import { useTableDesignerStore } from '../../../stores/table-designer-store'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import { createDeferred } from '../../helpers/assertion-utils'
import {
  DDL_DEBOUNCE_MS,
  DEFAULT_TABLE_PROPERTIES,
  INT_DISPLAY_LENGTH,
  LOADED_USERS_SCHEMA,
  RAPID_EDIT_COUNT,
  ROLE_ID_COLUMN_INDEX,
  alterUsersDdlRequest,
  usersSchemaWithEmailComment,
} from './store.fixtures'
import {
  clone,
  getGenerateDdlCalls,
  initCreateTab,
  initAlterTab,
  seedAlterTab,
  cleanUpTableDesignerStoreTest,
  setUpTableDesignerStoreTest,
  designerIpcFakes,
  registerTableDesignerIpc,
} from './test-helpers'

beforeEach(() => {
  setUpTableDesignerStoreTest()
})
afterEach(() => {
  cleanUpTableDesignerStoreTest()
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
    designerIpcFakes.loadTableForDesigner = () => schemaWithoutIntegerLengths
    designerIpcFakes.generateTableDdl = () => ({ ddl: '', warnings: [] })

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
    designerIpcFakes.loadTableForDesigner = () => {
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
    designerIpcFakes.generateTableDdl = () => {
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

    const first = createDeferred<{ ddl: string; warnings: string[] }>()
    const second = createDeferred<{ ddl: string; warnings: string[] }>()

    let callIndex = 0
    designerIpcFakes.generateTableDdl = () => {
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

    const first = createDeferred<{ ddl: string; warnings: string[] }>()
    designerIpcFakes.generateTableDdl = () => first.promise

    const firstRun = useTableDesignerStore.getState().regenerateDdl(TEST_TAB_ID)
    useTableDesignerStore.getState().updateTableName(TEST_TAB_ID, 'users_v2')

    first.resolve({ ddl: 'OLD SQL', warnings: ['old warning'] })
    await firstRun

    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].ddl).toBe('')
    expect(useTableDesignerStore.getState().tabs[TEST_TAB_ID].ddlWarnings).toEqual([])
  })
})
