import { describe, expect, it } from 'vitest'
import {
  initObjectEditorTab,
  patchObjectEditorTabState,
  removeObjectEditorTab,
  type ObjectEditorTabMeta,
} from '../../../stores/object-editor-store/object-editor-reducers'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'

const META: ObjectEditorTabMeta = {
  connectionId: TEST_CONNECTION_ID,
  database: 'shop',
  objectName: 'active_users',
  objectType: 'view',
  mode: 'alter',
}

describe('object editor reducers', () => {
  it('initialises a tab once', () => {
    const state = initObjectEditorTab({ tabs: {} }, { tabId: TEST_TAB_ID, meta: META })
    expect(state.tabs[TEST_TAB_ID]).toMatchObject({ ...META, content: '', isLoading: false })
    expect(initObjectEditorTab(state, { tabId: TEST_TAB_ID, meta: META })).toBe(state)
  })

  it('patches an existing tab only', () => {
    const state = initObjectEditorTab({ tabs: {} }, { tabId: TEST_TAB_ID, meta: META })
    const patched = patchObjectEditorTabState(state, {
      tabId: TEST_TAB_ID,
      partial: { content: 'SELECT 1' },
    })
    expect(patched.tabs[TEST_TAB_ID].content).toBe('SELECT 1')
    expect(patchObjectEditorTabState(state, { tabId: 'missing', partial: {} })).toBe(state)
  })

  it('removes an existing tab only', () => {
    const state = initObjectEditorTab({ tabs: {} }, { tabId: TEST_TAB_ID, meta: META })
    expect(removeObjectEditorTab(state, TEST_TAB_ID)).toEqual({ tabs: {} })
    expect(removeObjectEditorTab(state, 'missing')).toBe(state)
  })
})
