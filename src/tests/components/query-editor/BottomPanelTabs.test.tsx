import { resultWith } from '../../helpers/query-store-fixtures'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BottomPanelTabs } from '../../../components/query-editor/BottomPanelTabs'
import { useQueryStore } from '../../../stores/query-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import { ID_INT_COLUMNS, makeTabState, withRows } from '../../helpers/query-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { queryTab, tableTab } from '../../helpers/workspace-tab-fixtures'

const QUERY_TAB_ID = 'query-1'
const TABLE_TAB_ID = 'table-1'
const MIDDLE_MOUSE_BUTTON = 1

beforeEach(() => {
  useQueryStore.setState({ tabs: {} })
  resetWorkspaceStore()
})

describe('BottomPanelTabs', () => {
  it('renders combined result and table-data tabs and activates them', async () => {
    const user = userEvent.setup()

    useQueryStore.setState({
      tabs: {
        [QUERY_TAB_ID]: makeTabState({
          connectionId: TEST_CONNECTION_ID,
          tabStatus: 'success',
          results: [
            resultWith({
              resultStatus: 'success',
              ...withRows([[1]]),
              view: { slot: { columns: ID_INT_COLUMNS, totalRows: 1 } },
            }),
            resultWith({ resultStatus: 'error', errorMessage: 'broken' }),
          ],
          activeResultIndex: 0,
          activeBottomPanelItem: { type: 'result' },
        }),
      },
    })
    useWorkspaceStore.setState({
      tabsByConnection: {
        [TEST_CONNECTION_ID]: [
          queryTab(QUERY_TAB_ID, 'Query 1'),
          tableTab(TABLE_TAB_ID, {
            label: 'users',
            databaseName: 'app',
            objectName: 'users',
            parentQueryTabId: QUERY_TAB_ID,
          }),
        ],
      },
      activeTabByConnection: { [TEST_CONNECTION_ID]: QUERY_TAB_ID },
    })

    render(<BottomPanelTabs queryTabId={QUERY_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    expect(screen.getByRole('tab', { name: /result 1/i })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: /result 1/i })).toHaveAttribute(
      'aria-controls',
      'result-tabpanel-query-1-0'
    )
    expect(screen.getByRole('tab', { name: /result 2/i })).toHaveAttribute(
      'aria-controls',
      'result-tabpanel-query-1-1'
    )
    expect(screen.getByRole('tab', { name: /users/i })).toHaveAttribute(
      'aria-controls',
      'table-data-tabpanel-table-1'
    )
    expect(screen.getByRole('tab', { name: /users/i })).toBeInTheDocument()
    expect(screen.getByTestId('bottom-panel-tabs-separator')).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: /users/i }))

    expect(useQueryStore.getState().tabs[QUERY_TAB_ID]?.activeBottomPanelItem).toEqual({
      type: 'table-data',
      tabId: TABLE_TAB_ID,
    })

    await user.keyboard('{ArrowLeft}')

    expect(useQueryStore.getState().tabs[QUERY_TAB_ID]?.activeBottomPanelItem).toEqual({
      type: 'result',
    })
    expect(useQueryStore.getState().tabs[QUERY_TAB_ID]?.activeResultIndex).toBe(1)
  })

  it('does not render a separator when only result tabs are present', () => {
    useQueryStore.setState({
      tabs: {
        [QUERY_TAB_ID]: makeTabState({
          connectionId: TEST_CONNECTION_ID,
          tabStatus: 'success',
          results: [
            resultWith({ resultStatus: 'success' }),
            resultWith({ resultStatus: 'success' }),
          ],
          activeResultIndex: 0,
          activeBottomPanelItem: { type: 'result' },
        }),
      },
    })
    useWorkspaceStore.setState({
      tabsByConnection: { [TEST_CONNECTION_ID]: [] },
      activeTabByConnection: { [TEST_CONNECTION_ID]: QUERY_TAB_ID },
    })

    render(<BottomPanelTabs queryTabId={QUERY_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    expect(screen.queryByTestId('bottom-panel-tabs-separator')).not.toBeInTheDocument()
  })

  it('closes scoped table-data tabs from close button and middle click', async () => {
    const user = userEvent.setup()
    const closeTabSpy = vi
      .spyOn(useWorkspaceStore.getState(), 'closeTab')
      .mockImplementation(() => undefined)

    useQueryStore.setState({
      tabs: {
        [QUERY_TAB_ID]: makeTabState({
          connectionId: TEST_CONNECTION_ID,
          tabStatus: 'success',
          results: [resultWith({ resultStatus: 'success' })],
          activeResultIndex: 0,
          activeBottomPanelItem: { type: 'table-data', tabId: TABLE_TAB_ID },
        }),
      },
    })
    useWorkspaceStore.setState({
      tabsByConnection: {
        [TEST_CONNECTION_ID]: [
          tableTab(TABLE_TAB_ID, {
            label: 'users',
            databaseName: 'app',
            objectName: 'users',
            parentQueryTabId: QUERY_TAB_ID,
          }),
        ],
      },
      activeTabByConnection: { [TEST_CONNECTION_ID]: QUERY_TAB_ID },
    })

    render(<BottomPanelTabs queryTabId={QUERY_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    screen
      .getByTestId('bottom-panel-table-tab-table-1')
      .dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: MIDDLE_MOUSE_BUTTON }))
    expect(closeTabSpy).toHaveBeenCalledExactlyOnceWith(TEST_CONNECTION_ID, TABLE_TAB_ID)

    await user.click(screen.getByTestId('bottom-panel-close-table-1'))
    expect(closeTabSpy.mock.calls).toEqual([
      [TEST_CONNECTION_ID, TABLE_TAB_ID],
      [TEST_CONNECTION_ID, TABLE_TAB_ID],
    ])
  })
})
