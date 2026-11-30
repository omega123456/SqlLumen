import { describe, it, expect, beforeEach, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { WorkspaceTabs } from '../../../../components/workspace/WorkspaceTabs'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { queryTab, tableTab } from '../../../helpers/workspace-tab-fixtures'
import { WorkspaceTabRail } from '../../../../components/workspace/WorkspaceTabRail'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import { TAB_DRAG_SCENARIOS } from '../../../helpers/tab-pointer-fixtures'
import { setUpWorkspaceTabsTest } from './test-helpers'

beforeEach(() => {
  setUpWorkspaceTabsTest()
})

describe('WorkspaceTabs', () => {
  it('reorders movable tabs via drag and drop and keeps pinned tabs fixed', () => {
    useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID, false)
    useWorkspaceStore.getState().openProcessListTab(TEST_CONNECTION_ID)
    const firstQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    const secondQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q2')
    const thirdQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q3')
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const draggingTab = screen.getByTestId(`workspace-tab-${thirdQueryTabId}`)
    const targetTab = screen.getByTestId(`workspace-tab-${firstQueryTabId}`)
    const drag = TAB_DRAG_SCENARIOS.dropOnRightHalfOfEarlierTab
    vi.spyOn(targetTab, 'getBoundingClientRect').mockReturnValue(drag.targetRect)

    fireEvent.pointerDown(draggingTab, { button: 0, ...drag.start })
    fireEvent.pointerMove(window, drag.end)
    fireEvent.pointerUp(window, drag.end)

    const ordered = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    expect(ordered.map((tab) => (tab.type === 'query-editor' ? tab.id : tab.type))).toEqual([
      'history',
      'processlist',
      firstQueryTabId,
      thirdQueryTabId,
      secondQueryTabId,
    ])
  })

  it('does not reorder when pointer drag starts from the close button', () => {
    const firstQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    const secondQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q2')
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const closeButton = screen.getByLabelText('Close Q2')
    const drag = TAB_DRAG_SCENARIOS.dragFromCloseButton
    fireEvent.pointerDown(closeButton, { button: 0, ...drag.start })
    fireEvent.pointerMove(window, drag.end)
    fireEvent.pointerUp(window, drag.end)

    expect(
      useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID].filter((entry) => entry.type === 'query-editor')
        .map((entry) => entry.id)
    ).toEqual([firstQueryTabId, secondQueryTabId])
  })

  it('starts pointer reorder from the tab container body (not only label hotspot)', async () => {
    const firstQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    const secondQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q2')
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const tab = screen.getByTestId(`workspace-tab-${firstQueryTabId}`)
    const targetTab = screen.getByTestId(`workspace-tab-${secondQueryTabId}`)
    const drag = TAB_DRAG_SCENARIOS.dropAtLeftEdgeOfNextTab
    vi.spyOn(targetTab, 'getBoundingClientRect').mockReturnValue(drag.targetRect)

    fireEvent.pointerDown(tab, { button: 0, ...drag.start })
    fireEvent.pointerMove(window, drag.end)

    await waitFor(() => expect(tab).toHaveAttribute('data-dragging', 'true'))
    fireEvent.pointerUp(window, drag.end)

    expect(
      useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID].filter((entry) => entry.type === 'query-editor')
        .map((entry) => entry.id)
    ).toEqual([firstQueryTabId, secondQueryTabId])
  })

  it('with hideTableDataTabs=true, only scoped table-data tabs are excluded from the top rail', () => {
    useWorkspaceStore.setState((state) => ({
      ...state,
      activeTabByConnection: {
        ...state.activeTabByConnection,
        [TEST_CONNECTION_ID]: 'query-a',
      },
      tabsByConnection: {
        ...state.tabsByConnection,
        [TEST_CONNECTION_ID]: [
          queryTab('query-a', 'Query A'),
          tableTab('scoped-users', { databaseName: 'mydb', parentQueryTabId: 'query-a' }),
          tableTab('scoped-orders', {
            label: 'orders',
            databaseName: 'mydb',
            objectName: 'orders',
            parentQueryTabId: 'query-a',
          }),
          tableTab('table-data-products-standalone', {
            label: 'products',
            databaseName: 'mydb',
            objectName: 'products',
          }),
        ],
      },
    }))

    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} hideTableDataTabs={true} />)
    const row = screen.getByTestId('workspace-tabs')

    expect(within(row).queryByText('users')).not.toBeInTheDocument()
    expect(within(row).queryByText('orders')).not.toBeInTheDocument()
    expect(screen.queryByText('products')).not.toBeInTheDocument()

    expect(screen.getByTestId('workspace-group-rail-item-queries')).toHaveAccessibleName(
      'Queries, 1 tab'
    )
    expect(screen.getByTestId('workspace-group-rail-item-tables')).toHaveAccessibleName(
      'Tables, 1 tab'
    )
  })

  it('does not start pointer reorder for pinned tabs', () => {
    useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID)
    useWorkspaceStore.getState().openProcessListTab(TEST_CONNECTION_ID)
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const historyTab = screen.getByTestId('workspace-pinned-tab-history')
    const processTab = screen.getByTestId('workspace-pinned-tab-processlist')
    const drag = TAB_DRAG_SCENARIOS.shortDragOnPinnedTab

    fireEvent.pointerDown(historyTab, { button: 0, ...drag.start })
    fireEvent.pointerMove(window, drag.end)
    expect(historyTab).not.toHaveAttribute('data-dragging')

    fireEvent.pointerDown(processTab, { button: 0, ...drag.start })
    fireEvent.pointerMove(window, drag.end)
    expect(processTab).not.toHaveAttribute('data-dragging')
  })
})

describe('WorkspaceTabRail — safe subset reorder', () => {
  it('reordering in a filtered subset does not disturb tabs outside the visible group', () => {
    const tabAId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'A')
    const tabBId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'B')
    const tabCId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'C')
    const tabDId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'D')
    const allTabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const allMovableTabIds = [tabAId, tabBId, tabCId, tabDId]
    const visibleGroup = allTabs.filter((tab) => tab.id === tabAId || tab.id === tabCId)

    render(
      <WorkspaceTabRail
        connectionId={TEST_CONNECTION_ID}
        tabs={visibleGroup}
        allMovableTabIds={allMovableTabIds}
        activeTabId={null}
      />
    )

    const draggingTab = screen.getByTestId(`workspace-tab-${tabCId}`)
    const targetTab = screen.getByTestId(`workspace-tab-${tabAId}`)

    const drag = TAB_DRAG_SCENARIOS.dropOnLeftHalfOfEarlierTab
    vi.spyOn(targetTab, 'getBoundingClientRect').mockReturnValue(drag.targetRect)

    fireEvent.pointerDown(draggingTab, { button: 0, ...drag.start })
    fireEvent.pointerMove(window, drag.end)
    fireEvent.pointerUp(window, drag.end)

    const ordered = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const movableOrder = ordered
      .filter((tab) => [tabAId, tabBId, tabCId, tabDId].includes(tab.id))
      .map((tab) => tab.id)
    expect(movableOrder).toEqual([tabCId, tabAId, tabBId, tabDId])
  })

  it('reordering to end of visible subset inserts after last visible tab in full list', () => {
    const tabAId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'A')
    const tabBId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'B')
    const tabCId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'C')
    const allTabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const allMovableTabIds = [tabAId, tabBId, tabCId]
    const visibleGroup = allTabs.filter((tab) => tab.id === tabAId || tab.id === tabBId)

    render(
      <WorkspaceTabRail
        connectionId={TEST_CONNECTION_ID}
        tabs={visibleGroup}
        allMovableTabIds={allMovableTabIds}
        activeTabId={null}
      />
    )

    const draggingTab = screen.getByTestId(`workspace-tab-${tabAId}`)
    const targetTab = screen.getByTestId(`workspace-tab-${tabBId}`)

    const drag = TAB_DRAG_SCENARIOS.dropOnRightHalfOfLaterTab
    vi.spyOn(targetTab, 'getBoundingClientRect').mockReturnValue(drag.targetRect)

    fireEvent.pointerDown(draggingTab, { button: 0, ...drag.start })
    fireEvent.pointerMove(window, drag.end)
    fireEvent.pointerUp(window, drag.end)

    const ordered = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const movableOrder = ordered
      .filter((tab) => [tabAId, tabBId, tabCId].includes(tab.id))
      .map((tab) => tab.id)
    expect(movableOrder).toEqual([tabBId, tabAId, tabCId])
  })

  it('calls onRequestReorderTab with full-list insert index when reordering in subset', () => {
    const onRequestReorderTab = vi.fn()
    const tabAId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'A')
    const tabBId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'B')
    const tabCId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'C')
    const allTabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const visibleGroup = allTabs.filter((tab) => tab.id === tabAId || tab.id === tabCId)
    const allMovableTabIds = [tabAId, tabBId, tabCId]

    render(
      <WorkspaceTabRail
        connectionId={TEST_CONNECTION_ID}
        tabs={visibleGroup}
        allMovableTabIds={allMovableTabIds}
        activeTabId={null}
        onRequestReorderTab={onRequestReorderTab}
      />
    )

    const draggingTab = screen.getByTestId(`workspace-tab-${tabCId}`)
    const targetTab = screen.getByTestId(`workspace-tab-${tabAId}`)

    const drag = TAB_DRAG_SCENARIOS.dropOnLeftHalfOfEarlierTab
    vi.spyOn(targetTab, 'getBoundingClientRect').mockReturnValue(drag.targetRect)

    fireEvent.pointerDown(draggingTab, { button: 0, ...drag.start })
    fireEvent.pointerMove(window, drag.end)
    fireEvent.pointerUp(window, drag.end)

    expect(onRequestReorderTab).toHaveBeenCalledWith(tabCId, 0)
  })
})
