import { describe, expect, it } from 'vitest'
import {
  applyDesignerSchemaEdit,
  discardDesignerChanges,
  patchDesignerTab,
  removeDesignerTab,
} from '../../../stores/table-designer-store/designer-tab-reducers'
import {
  createBlankSchema,
  createDefaultTabState,
} from '../../../stores/table-designer-store/designer-schema'
import type { TableDesignerTabState } from '../../../stores/table-designer-store'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'

function createTab(overrides: Partial<TableDesignerTabState> = {}): TableDesignerTabState {
  return {
    ...createDefaultTabState({
      mode: 'create',
      connectionId: TEST_CONNECTION_ID,
      databaseName: 'shop',
      objectName: '',
    }),
    ...overrides,
  }
}

describe('designer tab reducers', () => {
  it('patches an existing tab and ignores a missing one', () => {
    const state = { tabs: { [TEST_TAB_ID]: createTab() } }
    const patched = patchDesignerTab(state, { tabId: TEST_TAB_ID, partial: { ddl: 'CREATE' } })
    expect(patched.tabs[TEST_TAB_ID].ddl).toBe('CREATE')
    expect(patchDesignerTab(state, { tabId: 'missing', partial: { ddl: 'x' } })).toBe(state)
  })

  it('applies a schema edit and recomputes dirtiness', () => {
    const state = { tabs: { [TEST_TAB_ID]: createTab({ validationErrors: { tableName: 'x' } }) } }
    const schema = { ...createBlankSchema(), tableName: 'orders' }
    const edited = applyDesignerSchemaEdit(state, { tabId: TEST_TAB_ID, edit: { schema: schema } })
    expect(edited.tabs[TEST_TAB_ID].currentSchema.tableName).toBe('orders')
    expect(edited.tabs[TEST_TAB_ID].isDirty).toBe(true)
    expect(edited.tabs[TEST_TAB_ID].validationErrors).toEqual({ tableName: 'x' })
    expect(applyDesignerSchemaEdit(state, { tabId: 'missing', edit: { schema: schema } })).toBe(
      state
    )
  })

  it('returns the same state when discarding or removing a missing tab', () => {
    const state = { tabs: {} }
    expect(discardDesignerChanges(state, 'missing')).toBe(state)
    expect(removeDesignerTab(state, 'missing')).toBe(state)
  })

  it('removes a tab', () => {
    const removed = removeDesignerTab({ tabs: { [TEST_TAB_ID]: createTab() } }, TEST_TAB_ID)
    expect(removed.tabs).toEqual({})
  })
})
