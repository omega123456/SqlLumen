import { afterEach, beforeEach } from 'vitest'
import { ipc } from '../../ipc-mock'
import {
  useSchemaIndexStore,
  _resetSchemaIndexStoreForTest,
} from '../../../stores/schema-index-store'

export const SESSION_ONE = 'session-1'
export const SESSION_TWO = 'session-2'
export const GET_INDEX_STATUS_COMMAND = 'get_index_status'
export const BUILD_SCHEMA_INDEX_COMMAND = 'build_schema_index'
export const FORCE_REBUILD_COMMAND = 'force_rebuild_schema_index'
export const INVALIDATE_SCHEMA_INDEX_COMMAND = 'invalidate_schema_index'
export const EMBEDDING_MODEL_SETTING_KEY = 'ai.embeddingModel'
export const NO_OP_SETTLE_WAIT_MS = 20
export const REBUILD_FAILURE_SETTLE_WAIT_MS = 50

export function registerSchemaIndexSetup(): void {
  beforeEach(() => {
    useSchemaIndexStore.setState(useSchemaIndexStore.getInitialState(), true)
    ipc.override(GET_INDEX_STATUS_COMMAND, () => ({ status: 'stale' }))
    ipc.override(BUILD_SCHEMA_INDEX_COMMAND, () => undefined)
    ipc.override(FORCE_REBUILD_COMMAND, () => undefined)
    ipc.override(INVALIDATE_SCHEMA_INDEX_COMMAND, () => undefined)
  })

  afterEach(() => {
    _resetSchemaIndexStoreForTest()
  })
}
