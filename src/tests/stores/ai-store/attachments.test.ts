import { beforeEach, describe, expect, it } from 'vitest'
import { useQueryStore } from '../../../stores/query-store'
import {
  attachSelection,
  attachmentDiffStatus,
  clearPendingAttachment,
  detachTab,
  diffAvailability,
  markReviewing,
  recordAppliedSuggestion,
  restoreTabStatus,
  textInRange,
} from '../../../stores/ai-store/attachments'
import { resetAssistantStore, useAssistantStore } from '../../../stores/ai-store/sessions'
import {
  ATTACHED_SELECTION_FIXTURE,
  CHAT_1,
  CONN_A,
  TAB_1,
  TAB_2,
  UPDATED_SELECTION_FIXTURE,
} from './store.fixtures'

beforeEach(() => {
  resetAssistantStore()
  useQueryStore.setState({ tabs: {} })
})

describe('ai-store/attachments', () => {
  it('manages pending attachments and detaches both pending and chat attachments on tab close', () => {
    attachSelection({ connectionId: CONN_A, selection: ATTACHED_SELECTION_FIXTURE })
    expect(useAssistantStore.getState().pendingAttachments[CONN_A]).toEqual(
      ATTACHED_SELECTION_FIXTURE
    )

    clearPendingAttachment(CONN_A)
    expect(useAssistantStore.getState().pendingAttachments[CONN_A]).toBeUndefined()

    attachSelection({ connectionId: CONN_A, selection: ATTACHED_SELECTION_FIXTURE })
    useAssistantStore.setState({ chatAttachments: { [CHAT_1]: ATTACHED_SELECTION_FIXTURE } })

    detachTab(TAB_1)
    expect(useAssistantStore.getState().pendingAttachments[CONN_A]).toBeUndefined()
    expect(useAssistantStore.getState().chatAttachments[CHAT_1]).toBeUndefined()
  })

  it('evaluates diff availability for missing, detached, changed, inactive and active editors', () => {
    expect(
      attachmentDiffStatus({ attachment: undefined, editorContent: 'SELECT 1', activeTabId: TAB_1 })
    ).toBe('noAttachment')
    expect(
      attachmentDiffStatus({
        attachment: ATTACHED_SELECTION_FIXTURE,
        editorContent: undefined,
        activeTabId: TAB_1,
      })
    ).toBe('detached')
    expect(
      attachmentDiffStatus({
        attachment: ATTACHED_SELECTION_FIXTURE,
        editorContent: 'SELECT * FROM orders',
        activeTabId: TAB_1,
      })
    ).toBe('changed')
    expect(
      attachmentDiffStatus({
        attachment: ATTACHED_SELECTION_FIXTURE,
        editorContent: ATTACHED_SELECTION_FIXTURE.sql,
        activeTabId: TAB_2,
      })
    ).toBe('inactive')
    expect(
      attachmentDiffStatus({
        attachment: ATTACHED_SELECTION_FIXTURE,
        editorContent: ATTACHED_SELECTION_FIXTURE.sql,
        activeTabId: TAB_1,
      })
    ).toBe('available')
    expect(textInRange('SELECT * FROM users', ATTACHED_SELECTION_FIXTURE.range)).toBe(
      'SELECT * FROM users'
    )
  })

  it('reads editor content from query store, updates applied suggestion ranges and locks review status', () => {
    useQueryStore.getState().setContent(TAB_1, ATTACHED_SELECTION_FIXTURE.sql)
    useAssistantStore.setState({ chatAttachments: { [CHAT_1]: ATTACHED_SELECTION_FIXTURE } })

    expect(
      diffAvailability(useAssistantStore.getState(), { chatId: CHAT_1, activeTabId: TAB_1 })
    ).toBe('available')

    recordAppliedSuggestion({
      tabId: TAB_1,
      previousRange: ATTACHED_SELECTION_FIXTURE.range,
      replacement: UPDATED_SELECTION_FIXTURE,
    })
    expect(useAssistantStore.getState().chatAttachments[CHAT_1]).toEqual(UPDATED_SELECTION_FIXTURE)

    markReviewing(TAB_1)
    expect(useQueryStore.getState().tabs[TAB_1].tabStatus).toBe('ai-reviewing')

    restoreTabStatus(TAB_1)
    expect(useQueryStore.getState().tabs[TAB_1].tabStatus).toBe('idle')
    restoreTabStatus('missing-tab')
  })
})
