import { describe, expect, it, vi } from 'vitest'

import {
  WORKSPACE_TAB_ACTIVATED_EVENT,
  WORKSPACE_TAB_DEACTIVATED_EVENT,
  dispatchWorkspaceTabActivated,
  dispatchWorkspaceTabDeactivated,
  subscribeToTabActivated,
  subscribeToTabDeactivated,
} from '../../lib/workspace-tab-activity-events'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../helpers/test-constants'

describe('workspace-tab-activity-events', () => {
  it('dispatches deactivated and activated events with tab detail', () => {
    const activatedListener = vi.fn()
    const deactivatedListener = vi.fn()

    document.addEventListener(WORKSPACE_TAB_ACTIVATED_EVENT, activatedListener)
    document.addEventListener(WORKSPACE_TAB_DEACTIVATED_EVENT, deactivatedListener)

    dispatchWorkspaceTabActivated(TEST_TAB_ID, TEST_CONNECTION_ID)
    dispatchWorkspaceTabDeactivated(TEST_TAB_ID, TEST_CONNECTION_ID)

    expect(
      activatedListener.mock.calls.map(([event]) =>
        event instanceof CustomEvent ? event.detail : undefined
      )
    ).toEqual([{ tabId: TEST_TAB_ID, connectionId: TEST_CONNECTION_ID }])
    expect(
      deactivatedListener.mock.calls.map(([event]) =>
        event instanceof CustomEvent ? event.detail : undefined
      )
    ).toEqual([{ tabId: TEST_TAB_ID, connectionId: TEST_CONNECTION_ID }])

    document.removeEventListener(WORKSPACE_TAB_ACTIVATED_EVENT, activatedListener)
    document.removeEventListener(WORKSPACE_TAB_DEACTIVATED_EVENT, deactivatedListener)
  })

  it('subscribes only to matching tab ids and unsubscribes cleanly', () => {
    const onActivated = vi.fn()
    const onDeactivated = vi.fn()

    const unsubscribeActivated = subscribeToTabActivated(TEST_TAB_ID, onActivated)
    const unsubscribeDeactivated = subscribeToTabDeactivated(TEST_TAB_ID, onDeactivated)

    dispatchWorkspaceTabActivated('tab-2', TEST_CONNECTION_ID)
    dispatchWorkspaceTabDeactivated('tab-2', TEST_CONNECTION_ID)
    expect(onActivated).not.toHaveBeenCalled()
    expect(onDeactivated).not.toHaveBeenCalled()

    dispatchWorkspaceTabActivated(TEST_TAB_ID, 'conn-2')
    dispatchWorkspaceTabDeactivated(TEST_TAB_ID, 'conn-2')
    expect(onActivated).toHaveBeenCalledExactlyOnceWith()
    expect(onDeactivated).toHaveBeenCalledExactlyOnceWith()

    unsubscribeActivated()
    unsubscribeDeactivated()

    dispatchWorkspaceTabActivated(TEST_TAB_ID, 'conn-3')
    dispatchWorkspaceTabDeactivated(TEST_TAB_ID, 'conn-3')
    expect(onActivated).toHaveBeenCalledExactlyOnceWith()
    expect(onDeactivated).toHaveBeenCalledExactlyOnceWith()
  })
})
