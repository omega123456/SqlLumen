import { useObjectEditorStore } from '../../../stores/object-editor-store'
import { useToastStore, _resetToastTimeoutsForTests } from '../../../stores/toast-store'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'

export function resetStores() {
  useObjectEditorStore.setState(useObjectEditorStore.getInitialState(), true)
  useToastStore.setState({ toasts: [] })
  _resetToastTimeoutsForTests()
}

export const defaultMeta = {
  connectionId: TEST_CONNECTION_ID,
  database: 'test_db',
  objectName: 'my_proc',
  objectType: 'procedure' as const,
  mode: 'alter' as const,
}
