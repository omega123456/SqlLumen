import { describe, it, expect, beforeEach, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { WorkspaceTabs } from '../../../../components/workspace/WorkspaceTabs'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { domRect } from '../../../helpers/dom-test-utils'
import { queryTab, tableTab } from '../../../helpers/workspace-tab-fixtures'
import { WorkspaceTabRail } from '../../../../components/workspace/WorkspaceTabRail'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import { setUpWorkspaceTabsTest } from './test-helpers'

beforeEach(() => {
  setUpWorkspaceTabsTest()
})

describe('WorkspaceTabs', () => {
  it('reorders movable tabs via drag and drop and keeps pinned tabs fixed', () => {
    useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID, false)
    useWorkspaceStore.getState().openProcessListTab(TEST_CONNECTION_ID)
    const q1 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    const q2 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q2')
    const q3 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q3')
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const draggingTab = screen.getByTestId(`workspace-tab-${q3}`)
    const targetTab = screen.getByTestId(`workspace-tab-${q1}`)
    vi.spyOn(targetTab, 'getBoundingClientRect').mockReturnValue(
      domRect({ left: 100, top: 0, width: 100, height: 30 })
    )

    fireEvent.pointerDown(draggingTab, { button: 0, clientX: 260, clientY: 15 })
    fireEvent.pointerMove(window, { clientX: 198, clientY: 15 })
    fireEvent.pointerUp(window, { clientX: 198, clientY: 15 })

    const ordered = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    expect(ordered.map((tab) => (tab.type === 'query-editor' ? tab.id : tab.type))).toEqual([
      'history',
      'processlist',
      q1,
      q3,
      q2,
    ])
  })

  it('does not reorder when pointer drag starts from the close button', () => {
    const q1 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    const q2 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q2')
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const closeButton = screen.getByLabelText('Close Q2')
    fireEvent.pointerDown(closeButton, { button: 0, clientX: 210, clientY: 15 })
    fireEvent.pointerMove(window, { clientX: 120, clientY: 15 })
    fireEvent.pointerUp(window, { clientX: 120, clientY: 15 })

    expect(
      useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID].filter((entry) => entry.type === 'query-editor')
        .map((entry) => entry.id)
    ).toEqual([q1, q2])
  })

  it('starts pointer reorder from the tab container body (not only label hotspot)', async () => {
    const q1 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    const q2 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q2')
    render(<WorkspaceTabs connectionId={TEST_CONNECTION_ID} />)

    const tab = screen.getByTestId(`workspace-tab-${q1}`)
    const targetTab = screen.getByTestId(`workspace-tab-${q2}`)
    vi.spyOn(targetTab, 'getBoundingClientRect').mockReturnValue(
      domRect({ left: 220, top: 0, width: 100, height: 30 })
    )

    fireEvent.pointerDown(tab, { button: 0, clientX: 180, clientY: 15 })
    fireEvent.pointerMove(window, { clientX: 222, clientY: 15 })

    await waitFor(() => expect(tab).toHaveAttribute('data-dragging', 'true'))
    fireEvent.pointerUp(window, { clientX: 222, clientY: 15 })

    expect(
      useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID].filter((entry) => entry.type === 'query-editor')
        .map((entry) => entry.id)
    ).toEqual([q1, q2])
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

    if (historyTab === null || processTab === null) {
      throw new Error('Expected pinned tabs to be rendered')
    }

    fireEvent.pointerDown(historyTab, { button: 0, clientX: 180, clientY: 15 })
    fireEvent.pointerMove(window, { clientX: 188, clientY: 15 })
    expect(historyTab).not.toHaveAttribute('data-dragging')

    fireEvent.pointerDown(processTab, { button: 0, clientX: 180, clientY: 15 })
    fireEvent.pointerMove(window, { clientX: 188, clientY: 15 })
    expect(processTab).not.toHaveAttribute('data-dragging')
  })
})

describe('WorkspaceTabRail — safe subset reorder', () => {
  /**
   * Full list: [pinned-history, pinned-processlist, A, B, C, D]
   * Visible group (subset): [A, C]   (B and D are intentionally excluded)
   * allMovableTabIds: [A, B, C, D]
   *
   * Reordering C before A (subsetInsertIndex=0) should translate to full list
   * insertIndex=0 (before A in the movable list), giving result [C, A, B, D].
   */
  it('reordering in a filtered subset does not disturb tabs outside the visible group', () => {
    const tabAId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'A')
    const tabBId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'B')
    const tabCId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'C')
    const tabDId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'D')
    const allTabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const allMovableTabIds = [tabAId, tabBId, tabCId, tabDId]
    // Visible group contains only A and C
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

    vi.spyOn(targetTab, 'getBoundingClientRect').mockReturnValue(
      domRect({ left: 100, top: 0, width: 100, height: 30 })
    )

    // Drag C over the left half of A → drop before A → subsetInsertIndex=0 → fullInsertIndex=0
    fireEvent.pointerDown(draggingTab, { button: 0, clientX: 260, clientY: 15 })
    fireEvent.pointerMove(window, { clientX: 130, clientY: 15 })
    fireEvent.pointerUp(window, { clientX: 130, clientY: 15 })

    const ordered = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    // C moved before A; B and D should remain in their original relative positions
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
    // Visible group contains only A and B; C is outside the visible group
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

    vi.spyOn(targetTab, 'getBoundingClientRect').mockReturnValue(
      domRect({ left: 200, top: 0, width: 100, height: 30 })
    )

    // Drag A over right half of B → drop after B → subsetInsertIndex=2 → fullInsertIndex=2
    // (after B, before C — C must stay after B in the full list)
    fireEvent.pointerDown(draggingTab, { button: 0, clientX: 120, clientY: 15 })
    fireEvent.pointerMove(window, { clientX: 270, clientY: 15 })
    fireEvent.pointerUp(window, { clientX: 270, clientY: 15 })

    const ordered = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const movableOrder = ordered
      .filter((tab) => [tabAId, tabBId, tabCId].includes(tab.id))
      .map((tab) => tab.id)
    // A moved after B; C stays after B
    expect(movableOrder).toEqual([tabBId, tabAId, tabCId])
  })

  it('calls onRequestReorderTab with full-list insert index when reordering in subset', () => {
    const onRequestReorderTab = vi.fn()
    const tabAId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'A')
    const tabBId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'B')
    const tabCId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'C')
    const allTabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    // Visible group: A and C; B is outside the group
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

    vi.spyOn(targetTab, 'getBoundingClientRect').mockReturnValue(
      domRect({ left: 100, top: 0, width: 100, height: 30 })
    )

    // Drag C before A → subsetInsertIndex=0 → should translate to fullInsertIndex=0
    fireEvent.pointerDown(draggingTab, { button: 0, clientX: 260, clientY: 15 })
    fireEvent.pointerMove(window, { clientX: 130, clientY: 15 })
    fireEvent.pointerUp(window, { clientX: 130, clientY: 15 })

    expect(onRequestReorderTab).toHaveBeenCalledWith(tabCId, 0)
  })
})
