import { useObjectEditorStore } from '../../../stores/object-editor-store'
import { useToastStore, _resetToastTimeoutsForTests } from '../../../stores/toast-store'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import {
  _clearAllRoutineCaches,
  getCachedRoutineParameters,
  getRoutineParameters,
} from '../../../components/query-editor/routine-parameter-cache'

export function resetStores() {
  useObjectEditorStore.setState(useObjectEditorStore.getInitialState(), true)
  useToastStore.setState({ toasts: [] })
  _resetToastTimeoutsForTests()
  _clearAllRoutineCaches()
}

export const defaultMeta = {
  connectionId: TEST_CONNECTION_ID,
  database: 'test_db',
  objectName: 'my_proc',
  objectType: 'procedure' as const,
  mode: 'alter' as const,
}

export async function cacheDefaultRoutineLookup(): Promise<void> {
  await getRoutineParameters({
    connectionId: defaultMeta.connectionId,
    database: defaultMeta.database,
    routineName: defaultMeta.objectName,
    routineType: defaultMeta.objectType,
  })
}

export function cachedDefaultRoutineLookup() {
  return getCachedRoutineParameters(
    defaultMeta.connectionId,
    defaultMeta.database,
    defaultMeta.objectName
  )
}
