import { describe, it, expect, beforeEach } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { WorkspaceTabs } from '../../../../components/workspace/WorkspaceTabs'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { requireDefined } from '../../../helpers/assertion-utils'
import { openTableDataTab } from '../../../helpers/workspace-tab-fixtures'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import { setUpWorkspaceTabsTest, chooseGroup } from './test-helpers'

beforeEach(() => {
  setUpWorkspaceTabsTest()
})

describe('WorkspaceTabs', () => {
  it('hides the tab strip while a pinned tab in the rail is selected', async () => {
    const user = userEvent.setup()
    act(() => {
      openTableDataTab({ label: 'users', databaseName: 'mydb', objectName: 'users' })
      useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID, false)
    })

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const historyTab = screen.getByTestId('workspace-pinned-tab-history')
    expect(historyTab).toHaveAttribute('aria-selected', 'false')
    expect(screen.getByTestId('workspace-group-rail')).toContainElement(historyTab)

    await user.click(historyTab)

    expect(historyTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('workspace-group-rail-item-tables')).toHaveAttribute(
      'aria-selected',
      'false'
    )
    expect(screen.getByTestId('workspace-tabs')).not.toBeVisible()

    await user.click(screen.getByTestId('workspace-group-rail-item-tables'))

    expect(screen.getByTestId('workspace-tabs')).toBeVisible()
    expect(screen.getByText('users')).toBeVisible()
  })

  it('renders only the pinned tabs in the rail when no group is open', () => {
    act(() => {
      useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID, false)
    })

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const rail = screen.getByTestId('workspace-group-rail')
    expect(within(rail).getAllByRole('tab')).toEqual([
      screen.getByTestId('workspace-pinned-tab-history'),
    ])
    expect(screen.getByTestId('workspace-group-rail-marker')).not.toBeVisible()
    expect(screen.getByTestId('new-query-tab-button')).toBeInTheDocument()
  })

  it('moves focus from the group rail into the shown tabs with ArrowRight and back with ArrowUp', async () => {
    const user = userEvent.setup()
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query A')

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const railItem = screen.getByTestId('workspace-group-rail-item-queries')
    const memberTab = screen
      .getByTestId(`workspace-tab-${queryTabId}`)
      .querySelector('[role="button"]')

    if (!memberTab) {
      throw new Error('Expected workspace member tab label button to exist')
    }

    act(() => railItem.focus())
    await user.keyboard('{ArrowLeft}')
    expect(railItem).toHaveFocus()

    await user.keyboard('{ArrowRight}')
    await waitFor(() => {
      expect(memberTab).toHaveFocus()
    })

    await user.keyboard('{ArrowUp}')
    expect(railItem).toHaveFocus()
  })

  it('ArrowRight on the rail activates the shown group while a pinned tab is selected', async () => {
    const user = userEvent.setup()
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query A')
    useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID, false)

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    await user.click(screen.getByTestId('workspace-pinned-tab-history'))

    act(() => screen.getByTestId('workspace-group-rail-item-queries').focus())
    await user.keyboard('{ArrowRight}')

    await waitFor(() => {
      const memberTab = screen
        .getByTestId(`workspace-tab-${queryTabId}`)
        .querySelector('[role="button"]')
      expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(
        queryTabId
      )
      expect(memberTab).toHaveFocus()
    })
  })

  it('renders the "+" button after the scrollable tab area and the pinned tabs in the rail', () => {
    act(() => {
      useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query A')
      useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID, false)
      useWorkspaceStore.getState().openProcessListTab(TEST_CONNECTION_ID)
    })

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)
    const members = screen.getByTestId('workspace-tab-members')
    const memberTab = within(members).getByText('Query A')
    const scrollArea = requireDefined(
      Array.from(members.children).find((child) => child.contains(memberTab)),
      'scrollArea'
    )
    const newTabButton = screen.getByTestId('new-query-tab-button')

    expect(members.contains(newTabButton)).toBe(true)
    expect(scrollArea.contains(newTabButton)).toBe(false)
    expect(
      scrollArea.compareDocumentPosition(newTabButton) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()

    const rail = screen.getByTestId('workspace-group-rail')
    expect(rail).toContainElement(screen.getByTestId('workspace-pinned-tab-history'))
    expect(rail).toContainElement(screen.getByTestId('workspace-pinned-tab-processlist'))
    expect(members.contains(screen.getByTestId('workspace-pinned-tab-history'))).toBe(false)
  })

  it('renders the group rail outside the tab strip, before it', () => {
    act(() => {
      useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query A')
    })

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)
    const strip = screen.getByTestId('workspace-tabs')
    const rail = screen.getByTestId('workspace-group-rail')

    expect(strip.contains(rail)).toBe(false)
    expect(strip.compareDocumentPosition(rail) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
  })

  it('lays the body out beside the rail and under the strip', () => {
    act(() => {
      useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query A')
    })

    render(
      <WorkspaceTabs connectionId={TEST_CONNECTION_ID}>
        <div data-testid="workspace-body-probe" />
      </WorkspaceTabs>
    )

    const strip = screen.getByTestId('workspace-tabs')
    const body = screen.getByTestId('workspace-body-probe')
    expect(strip.contains(body)).toBe(false)
    expect(strip.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(body.parentElement?.parentElement).toBe(strip.parentElement)
  })

  it('names the icon-only pinned tabs and activates them from the rail', async () => {
    const user = userEvent.setup()
    act(() => {
      useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID)
      useWorkspaceStore.getState().openProcessListTab(TEST_CONNECTION_ID)
      useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
    })

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    expect(screen.getByRole('tab', { name: 'History' })).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Process list' }))

    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(
      'processlist-conn-1'
    )
  })

  it('activates the most recent tab in a stack when clicking its stack chip', async () => {
    const user = userEvent.setup()

    const queryA = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query A')
    openTableDataTab({ label: 'users', databaseName: 'mydb', objectName: 'users' })
    const queryB = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query B')

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    act(() => {
      useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, queryA)
      useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, queryB)
      useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, queryA)
    })

    await chooseGroup(user, 'tables')
    await chooseGroup(user, 'queries')

    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(queryA)
  })

  it('falls back to the first visible stack member when no recency exists', async () => {
    const user = userEvent.setup()

    const queryA = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query A')
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query B')

    useWorkspaceStore.setState((state) => ({
      stackRecencyByConnection: {
        ...state.stackRecencyByConnection,
        [TEST_CONNECTION_ID]: {},
      },
      activeTabByConnection: {
        ...state.activeTabByConnection,
        [TEST_CONNECTION_ID]: null,
      },
    }))

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    await chooseGroup(user, 'queries')

    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(queryA)
  })

  it('does not activate a different stack when navigation is blocked on the current tab', async () => {
    const user = userEvent.setup()

    const activeQueryId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query A')
    const tableTabId = (() => {
      openTableDataTab({ label: 'users', databaseName: 'mydb', objectName: 'users' })
      return useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]
    })()
    act(() => {
      useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, activeQueryId)
    })
    expect(tableTabId).not.toBe(activeQueryId)
    useWorkspaceStore.getState().setBlockingNavigation(activeQueryId, true)

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    await chooseGroup(user, 'tables')

    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(
      activeQueryId
    )
    expect(screen.queryByText('users')).not.toBeInTheDocument()
  })
})
