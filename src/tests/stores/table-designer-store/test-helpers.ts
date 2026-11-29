import type { TableDesignerSchema } from '../../../types/schema'
import { vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { useTableDesignerStore } from '../../../stores/table-designer-store'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import { LOADED_USERS_SCHEMA } from './store.fixtures'

export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function getGenerateDdlCalls() {
  return ipc.calls('generate_table_ddl')
}

export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })

  return { promise, resolve, reject }
}

export function initCreateTab(tabId = TEST_TAB_ID) {
  useTableDesignerStore.getState().initTab(tabId, {
    mode: 'create',
    connectionId: TEST_CONNECTION_ID,
    databaseName: 'app_db',
    objectName: '__new_table__',
  })
}

export function initAlterTab(tabId = TEST_TAB_ID) {
  useTableDesignerStore.getState().initTab(tabId, {
    mode: 'alter',
    connectionId: TEST_CONNECTION_ID,
    databaseName: 'app_db',
    objectName: 'users',
  })
}

export function seedAlterTab(tabId = TEST_TAB_ID) {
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

export function cleanUpTableDesignerStoreTest(): void {
  vi.clearAllTimers()
  vi.useRealTimers()
}

export function setUpTableDesignerStoreTest(): void {
  vi.useFakeTimers()

  Object.keys(useTableDesignerStore.getState().tabs).forEach((tabId) => {
    useTableDesignerStore.getState().cleanupTab(tabId)
  })

  for (const tabId of [TEST_TAB_ID, 'tab-2', 'debounce-tab', 'load-tab']) {
    useTableDesignerStore.getState().cleanupTab(tabId)
  }

  useTableDesignerStore.setState({ tabs: {} })
  designerIpcFakes.loadTableForDesigner = () => clone(LOADED_USERS_SCHEMA)
  designerIpcFakes.generateTableDdl = () => ({ ddl: 'CREATE TABLE users (...);', warnings: [] })
  registerTableDesignerIpc()
}

interface DesignerIpcFakes {
  loadTableForDesigner: () => Promise<TableDesignerSchema> | TableDesignerSchema
  generateTableDdl: () =>
    Promise<{ ddl: string; warnings: string[] }> | { ddl: string; warnings: string[] }
}

export const designerIpcFakes: DesignerIpcFakes = {
  loadTableForDesigner: () => clone(LOADED_USERS_SCHEMA),
  generateTableDdl: () => ({ ddl: '', warnings: [] }),
}

export function registerTableDesignerIpc(): void {
  ipc.override('load_table_for_designer', () => designerIpcFakes.loadTableForDesigner())
  ipc.override('generate_table_ddl', () => designerIpcFakes.generateTableDdl())
}
