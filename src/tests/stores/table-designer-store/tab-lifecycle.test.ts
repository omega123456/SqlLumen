import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { useTableDesignerStore } from '../../../stores/table-designer-store'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import {
  DEFAULT_NEW_COLUMN,
  DEFAULT_TABLE_PROPERTIES,
  LOADED_USERS_SCHEMA,
  alterUsersDdlRequest,
} from './store.fixtures'
import {
  getGenerateDdlCalls,
  initCreateTab,
  initAlterTab,
  seedAlterTab,
  cleanUpTableDesignerStoreTest,
  setUpTableDesignerStoreTest,
  registerTableDesignerIpc,
} from './test-helpers'

beforeEach(() => {
  setUpTableDesignerStoreTest()
})
afterEach(() => {
  cleanUpTableDesignerStoreTest()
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
