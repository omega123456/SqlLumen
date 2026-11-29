import { describe, expect, it } from 'vitest'
import { patchAiTab, putAiTab, removeAiTab } from '../../../stores/ai-store/ai-tab-reducers'
import { makeAiTabState } from '../../helpers/ai-test-utils'
import { TEST_TAB_ID } from '../../helpers/test-constants'

describe('ai tab reducers', () => {
  it('puts a tab', () => {
    const tab = makeAiTabState()
    expect(putAiTab({ tabs: {} }, { tabId: TEST_TAB_ID, tab: tab }).tabs[TEST_TAB_ID]).toBe(tab)
  })

  it('patches an existing tab without touching the fallback', () => {
    const state = { tabs: { [TEST_TAB_ID]: makeAiTabState({ error: 'boom' }) } }
    const patched = patchAiTab(state, {
      tabId: TEST_TAB_ID,
      partial: { isPanelOpen: true },
      fallbackTab: makeAiTabState(),
    })
    expect(patched.tabs[TEST_TAB_ID]).toMatchObject({ isPanelOpen: true, error: 'boom' })
  })

  it('seeds a missing tab from the fallback before patching', () => {
    const patched = patchAiTab(
      { tabs: {} },
      { tabId: TEST_TAB_ID, partial: { isGenerating: true }, fallbackTab: makeAiTabState() }
    )
    expect(patched.tabs[TEST_TAB_ID]).toEqual(makeAiTabState({ isGenerating: true }))
  })

  it('removes a tab', () => {
    const state = { tabs: { [TEST_TAB_ID]: makeAiTabState(), 'tab-2': makeAiTabState() } }
    expect(Object.keys(removeAiTab(state, TEST_TAB_ID).tabs)).toEqual(['tab-2'])
  })
})
