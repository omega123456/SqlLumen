import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { useConnectionStore } from '../../../stores/connection-store'
import {
  PANE_WIDTH_SETTING_KEY,
  answerApproval,
  clearComposerFocusRequest,
  dismissActivityError,
  isPaneOpen,
  loadActivity,
  openActivity,
  openPane,
  rememberPaneWidth,
  restorePaneWidth,
  reviewInChat,
  setActivityOpen,
  setPaneOpen,
  stopActivityOperation,
} from '../../../stores/ai-store/activity'
import { receiveAssistantEvent } from '../../../stores/ai-store/events'
import { DEFAULT_PANE_WIDTH_PX } from '../../../stores/ai-store/pane-layout'
import {
  applySnapshot,
  resetAssistantStore,
  useAssistantStore,
} from '../../../stores/ai-store/sessions'
import {
  ACTIVITY_SNAPSHOT_FIXTURE,
  APPROVAL_1,
  APPROVAL_1_SNAPSHOT,
  APPROVAL_2,
  APPROVAL_B_SNAPSHOT,
  CHAT_1,
  CHAT_B1,
  CONN_A,
  CONN_B,
  CUSTOM_PANE_WIDTH,
  DEBOUNCE_MS,
  OP_1,
  OP_2,
  OPERATION_B_SNAPSHOT,
  RESTORED_PANE_WIDTH,
  SESSION_A_SNAPSHOT,
  SESSION_B_SNAPSHOT,
  assistantEvent,
} from './store.fixtures'
import { INITIAL_ACTIVITY_FEED } from '../../../stores/ai-store/activity-sections'
import {
  FEED_WITH_LOAD_ERROR,
  FEED_WITH_STOP_ERROR,
  LOADED_FEED,
  OP_1_STOP,
  STALE_APPROVAL_ROW_ERRORS,
} from './activity.fixtures'

beforeEach(() => {
  resetAssistantStore()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('ai-store/activity', () => {
  it('loads activity, opens the panel, stops operations and handles errors', async () => {
    ipc.override('assistant_activity', () => ACTIVITY_SNAPSHOT_FIXTURE)

    expect(useAssistantStore.getState().activityFeed).toEqual(INITIAL_ACTIVITY_FEED)
    await openActivity()
    expect(useAssistantStore.getState().pane.activityOpen).toBe(true)
    expect(useAssistantStore.getState().directory).toEqual(ACTIVITY_SNAPSHOT_FIXTURE.sessions)
    expect(useAssistantStore.getState().activityFeed).toEqual(LOADED_FEED)

    ipc.override('assistant_stop_operation', () => {
      throw new Error('Stop RPC failed')
    })
    await stopActivityOperation(OP_1_STOP)
    expect(useAssistantStore.getState().activityFeed).toEqual(FEED_WITH_STOP_ERROR)

    ipc.override('assistant_stop_operation', () => false)
    await stopActivityOperation(OP_1_STOP)
    expect(ipc.calls('assistant_stop_operation')).toEqual([
      { operationId: OP_1 },
      { operationId: OP_1 },
    ])
    expect(ipc.calls('assistant_activity')).toEqual([{}, {}])
    expect(useAssistantStore.getState().activityFeed).toEqual(LOADED_FEED)

    ipc.override('assistant_activity', () => {
      throw new Error('Load failed')
    })
    await loadActivity()
    expect(useAssistantStore.getState().activityFeed).toEqual(FEED_WITH_LOAD_ERROR)
    dismissActivityError()
    expect(useAssistantStore.getState().activityFeed).toEqual(LOADED_FEED)

    setActivityOpen(false)
    expect(useAssistantStore.getState().pane.activityOpen).toBe(false)
  })

  it('does not bring back work that ended while the activity was loading', async () => {
    const { lastSequence } = ACTIVITY_SNAPSHOT_FIXTURE
    applySnapshot({
      connectionId: CONN_A,
      snapshot: {
        ...SESSION_A_SNAPSHOT,
        lastSequence: lastSequence + 1,
        pendingApprovals: [],
        operations: [],
      },
    })
    ipc.override('assistant_activity', () => {
      receiveAssistantEvent(
        assistantEvent(
          lastSequence + 1,
          { kind: 'approvalResolved', approvalId: APPROVAL_2, resolution: 'rejected' },
          APPROVAL_B_SNAPSHOT.request.identity
        )
      )
      return ACTIVITY_SNAPSHOT_FIXTURE
    })

    await loadActivity()

    const state = useAssistantStore.getState()
    expect(state.approvals).toEqual({})
    expect(state.operations).toEqual({ [OP_2]: OPERATION_B_SNAPSHOT })
  })

  it('submits approval decisions and focuses the originating connection and chat on review', async () => {
    applySnapshot({ connectionId: CONN_A, snapshot: SESSION_A_SNAPSHOT })
    ipc.override('assistant_session_snapshot', () => SESSION_A_SNAPSHOT)
    const switchTab = vi.spyOn(useConnectionStore.getState(), 'switchTab')

    await answerApproval({ approval: APPROVAL_1_SNAPSHOT, decision: 'approve' })
    expect(ipc.payloads('assistant_decide_approval')).toEqual([
      {
        approvalId: APPROVAL_1,
        session: SESSION_A_SNAPSHOT.session,
        chat: CHAT_1,
        fingerprint: APPROVAL_1_SNAPSHOT.fingerprint,
        decision: 'approve',
      },
    ])

    await reviewInChat({ connectionId: CONN_A, chatId: CHAT_1 })
    expect(switchTab).toHaveBeenCalledWith(CONN_A)
    expect(isPaneOpen(useAssistantStore.getState(), CONN_A)).toBe(true)
    expect(useAssistantStore.getState().connections[CONN_A].selectedChatId).toBe(CHAT_1)
    expect(useAssistantStore.getState().pane.composerFocusConnection).toBe(CONN_A)
    clearComposerFocusRequest()
    expect(useAssistantStore.getState().pane.composerFocusConnection).toBeNull()

    ipc.override('assistant_decide_approval', () => {
      throw new Error('Stale approval')
    })
    await answerApproval({ approval: APPROVAL_1_SNAPSHOT, decision: 'reject' })
    expect(useAssistantStore.getState().connectionErrors[CONN_A]).toBe('Stale approval')
    expect(useAssistantStore.getState().activityFeed.rowErrors).toEqual(STALE_APPROVAL_ROW_ERRORS)

    switchTab.mockRestore()
  })

  it('persists debounced pane widths, restores valid widths and opens per-connection panes', async () => {
    vi.useFakeTimers()
    ipc.override('assistant_session_snapshot', () => SESSION_B_SNAPSHOT)

    await openPane(CONN_B)
    expect(isPaneOpen(useAssistantStore.getState(), CONN_B)).toBe(true)
    expect(useAssistantStore.getState().connections[CONN_B].selectedChatId).toBe(CHAT_B1)

    rememberPaneWidth(0)
    expect(useAssistantStore.getState().pane.widthPx).toBe(DEFAULT_PANE_WIDTH_PX)

    rememberPaneWidth(CUSTOM_PANE_WIDTH)
    vi.advanceTimersByTime(DEBOUNCE_MS)
    expect(useAssistantStore.getState().pane.widthPx).toBe(CUSTOM_PANE_WIDTH)
    expect(ipc.payloads('set_setting')).toEqual([
      { key: PANE_WIDTH_SETTING_KEY, value: String(CUSTOM_PANE_WIDTH) },
    ])

    restorePaneWidth('not-a-number')
    expect(useAssistantStore.getState().pane.widthPx).toBe(CUSTOM_PANE_WIDTH)
    restorePaneWidth(String(RESTORED_PANE_WIDTH))
    expect(useAssistantStore.getState().pane.widthPx).toBe(RESTORED_PANE_WIDTH)

    setPaneOpen(CONN_B, false)
    expect(isPaneOpen(useAssistantStore.getState(), CONN_B)).toBe(false)
  })
})
