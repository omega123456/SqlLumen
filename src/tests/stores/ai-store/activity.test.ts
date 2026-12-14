import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { useConnectionStore } from '../../../stores/connection-store'
import {
  PANE_WIDTH_SETTING_KEY,
  activityCounts,
  activityGroups,
  answerApproval,
  countsLabel,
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
import {
  DEFAULT_PANE_WIDTH_PX,
  applySnapshot,
  resetAssistantStore,
  useAssistantStore,
} from '../../../stores/ai-store/sessions'
import {
  ACTIVITY_SNAPSHOT_FIXTURE,
  APPROVAL_1,
  APPROVAL_1_SNAPSHOT,
  CHAT_1,
  CHAT_B1,
  CONN_A,
  CONN_B,
  CUSTOM_PANE_WIDTH,
  DEBOUNCE_MS,
  OP_1,
  RESTORED_PANE_WIDTH,
  SESSION_A_SNAPSHOT,
  SESSION_B_SNAPSHOT,
  TWO_PENDING,
} from './store.fixtures'

beforeEach(() => {
  resetAssistantStore()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('ai-store/activity', () => {
  it('computes counts, sorted groups and labels across connections', () => {
    applySnapshot({ connectionId: CONN_A, snapshot: SESSION_A_SNAPSHOT })
    applySnapshot({ connectionId: CONN_B, snapshot: SESSION_B_SNAPSHOT })
    const state = useAssistantStore.getState()

    const counts = activityCounts(state)
    expect(counts).toEqual({ pending: TWO_PENDING, running: 1 })
    expect(countsLabel(counts)).toBe('1 running · 2 pending')
    expect(countsLabel({ pending: 0, running: 1 })).toBe('1 running')

    const groups = activityGroups(state)
    expect(groups.map((group) => [group.label, group.runningCount, group.items.length])).toEqual([
      ['Billing', 0, TWO_PENDING],
      ['Commerce', 1, 1],
    ])
  })

  it('loads activity, opens the panel, stops operations and handles errors', async () => {
    ipc.override('assistant_activity', () => ACTIVITY_SNAPSHOT_FIXTURE)

    await openActivity()
    expect(useAssistantStore.getState().pane.activityOpen).toBe(true)
    expect(useAssistantStore.getState().directory).toEqual(ACTIVITY_SNAPSHOT_FIXTURE.sessions)

    ipc.override('assistant_stop_operation', () => false)
    await stopActivityOperation(OP_1)
    expect(ipc.calls('assistant_stop_operation')).toEqual([{ operationId: OP_1 }])
    expect(ipc.calls('assistant_activity')).toEqual([{}, {}])

    ipc.override('assistant_stop_operation', () => {
      throw new Error('Stop RPC failed')
    })
    await stopActivityOperation(OP_1)
    expect(useAssistantStore.getState().activityError).toBe('Stop RPC failed')

    dismissActivityError()
    expect(useAssistantStore.getState().activityError).toBeNull()

    ipc.override('assistant_activity', () => {
      throw new Error('Load failed')
    })
    await loadActivity()
    expect(useAssistantStore.getState().activityError).toBe('Load failed')

    setActivityOpen(false)
    expect(useAssistantStore.getState().pane.activityOpen).toBe(false)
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

    ipc.override('assistant_decide_approval', () => {
      throw new Error('Stale approval')
    })
    await answerApproval({ approval: APPROVAL_1_SNAPSHOT, decision: 'reject' })
    expect(useAssistantStore.getState().connectionErrors[CONN_A]).toBe('Stale approval')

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
