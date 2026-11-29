import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  RAIL_TOOLTIP_DELAY_MS,
  WorkspaceGroupRail,
} from '../../../../components/workspace/WorkspaceGroupRail'
import { HISTORY, item, pinned, PROCESSLIST, QUERIES, resetGroupRailStores } from './test-helpers'

beforeEach(() => {
  resetGroupRailStores()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('WorkspaceGroupRail pinned tabs', () => {
  it('renders History and Process list as icon-only tabs after the groups', () => {
    render(
      <WorkspaceGroupRail
        stackGroups={[QUERIES]}
        value="queries"
        onSelect={vi.fn()}
        pinnedTabs={[HISTORY, PROCESSLIST]}
      />
    )

    const rail = screen.getByTestId('workspace-group-rail')
    expect(
      within(rail)
        .getAllByRole('tab')
        .map((tab) => tab.getAttribute('data-testid'))
    ).toEqual([
      'workspace-group-rail-item-queries',
      'workspace-pinned-tab-history',
      'workspace-pinned-tab-processlist',
    ])
    expect(pinned('history')).toHaveAccessibleName('History')
    expect(pinned('history')).toHaveTextContent('')
    expect(pinned('processlist')).toHaveAccessibleName('Process list')
    expect(screen.getByTestId('workspace-group-rail-pinned')).toContainElement(pinned('history'))
    expect(
      item('queries').compareDocumentPosition(pinned('history')) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })

  it('takes the selection and tab stop from the shown group while selected', () => {
    render(
      <WorkspaceGroupRail
        stackGroups={[QUERIES]}
        value="queries"
        onSelect={vi.fn()}
        pinnedTabs={[HISTORY, PROCESSLIST]}
        activePinnedTabId="p1"
      />
    )

    expect(pinned('processlist')).toHaveAttribute('aria-selected', 'true')
    expect(pinned('processlist')).toHaveAttribute('tabindex', '0')
    expect(pinned('history')).toHaveAttribute('aria-selected', 'false')
    expect(item('queries')).toHaveAttribute('aria-selected', 'false')
    expect(item('queries')).toHaveAttribute('tabindex', '-1')
    expect(screen.getByTestId('workspace-group-rail-marker')).toBeVisible()
  })

  it('marks a pinned tab selected when no group is open', () => {
    render(
      <WorkspaceGroupRail
        stackGroups={[]}
        value={null}
        onSelect={vi.fn()}
        pinnedTabs={[HISTORY]}
        activePinnedTabId="h1"
      />
    )

    expect(pinned('history')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('workspace-group-rail-marker')).toBeVisible()
  })

  it('selects a pinned tab on click and shows its name in a tooltip', () => {
    vi.useFakeTimers()
    const onSelectPinned = vi.fn()
    render(
      <WorkspaceGroupRail
        stackGroups={[QUERIES]}
        value="queries"
        onSelect={vi.fn()}
        pinnedTabs={[HISTORY]}
        onSelectPinned={onSelectPinned}
      />
    )

    fireEvent.mouseEnter(pinned('history'))
    act(() => vi.advanceTimersByTime(RAIL_TOOLTIP_DELAY_MS))
    expect(screen.getByTestId('workspace-group-rail-tooltip')).toHaveTextContent(/^History$/)

    fireEvent.click(pinned('history'))
    expect(onSelectPinned).toHaveBeenCalledWith('h1')
    expect(screen.queryByTestId('workspace-group-rail-tooltip')).not.toBeInTheDocument()
  })

  it('moves through groups and pinned tabs with the arrow keys', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const onSelectPinned = vi.fn()
    const onFocusMembers = vi.fn()
    render(
      <WorkspaceGroupRail
        stackGroups={[QUERIES]}
        value="queries"
        onSelect={onSelect}
        onFocusMembers={onFocusMembers}
        pinnedTabs={[HISTORY, PROCESSLIST]}
        onSelectPinned={onSelectPinned}
      />
    )

    act(() => item('queries').focus())
    await user.keyboard('{ArrowDown}')
    expect(onSelectPinned).toHaveBeenLastCalledWith('h1')
    expect(pinned('history')).toHaveFocus()

    await user.keyboard('{End}')
    expect(onSelectPinned).toHaveBeenLastCalledWith('p1')
    expect(pinned('processlist')).toHaveFocus()

    await user.keyboard('{ArrowRight}')
    expect(onFocusMembers).not.toHaveBeenCalled()
    expect(pinned('processlist')).toHaveFocus()

    await user.keyboard('{ArrowDown}')
    expect(onSelect).toHaveBeenLastCalledWith('queries')
    expect(item('queries')).toHaveFocus()
  })
})
