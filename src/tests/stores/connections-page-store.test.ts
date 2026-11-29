import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useConnectionsPageStore } from '../../stores/connections-page-store'
import { TEST_CONNECTION_ID } from '../helpers/test-constants'

beforeEach(() => {
  useConnectionsPageStore.getState().closePage()
})

describe('connections page store', () => {
  it('opens on the board and shows a profile', () => {
    const page = useConnectionsPageStore.getState()
    page.openPage()
    page.showProfile({ kind: 'existing', profileId: TEST_CONNECTION_ID })
    expect(useConnectionsPageStore.getState()).toMatchObject({
      isOpen: true,
      view: { kind: 'profile', target: { kind: 'existing', profileId: TEST_CONNECTION_ID } },
    })
    page.showBoard()
    expect(useConnectionsPageStore.getState().view).toEqual({ kind: 'board' })
  })

  it('leaves at once without edits, and asks first with them', () => {
    const page = useConnectionsPageStore.getState()
    const leave = vi.fn()
    page.requestLeave(leave)
    expect(leave.mock.calls).toEqual([[]])

    page.setUnsavedEdits(true)
    page.requestLeave(leave)
    expect(leave.mock.calls).toEqual([[]])
    page.cancelLeave()
    expect(useConnectionsPageStore.getState().pendingLeave).toBeNull()

    page.requestLeave(leave)
    page.confirmLeave()
    expect(leave.mock.calls).toEqual([[], []])
    expect(useConnectionsPageStore.getState().hasUnsavedEdits).toBe(false)
  })
})
