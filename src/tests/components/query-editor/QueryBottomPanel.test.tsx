import type { ComponentProps } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryBottomPanel } from '../../../components/query-editor/QueryBottomPanel'
import { useQueryStore } from '../../../stores/query-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import type { TableDataTab } from '../../../types/schema'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import { makeTabState, withRows } from '../../helpers/query-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { tableTab } from '../../helpers/workspace-tab-fixtures'
import * as ResultPanelModule from '../../../components/query-editor/ResultPanel'
import * as TableDataTabModule from '../../../components/table-data/TableDataTab'

type ResultPanelProps = ComponentProps<typeof ResultPanelModule.ResultPanel>
type TableDataTabProps = ComponentProps<typeof TableDataTabModule.TableDataTab>

const QUERY_TAB_ID = 'query-1'
const USERS_TABLE_TAB_ID = 'table-1'
const ORDERS_TABLE_TAB_ID = 'table-2'
const SECOND_RESULT_VALUE = 2

function scopedTableTab(id: string, tableName: string): TableDataTab {
  return tableTab(id, {
    label: tableName,
    connectionId: TEST_CONNECTION_ID,
    databaseName: 'app',
    objectName: tableName,
    parentQueryTabId: QUERY_TAB_ID,
  })
}

function seedQueryBottomPanel(options: {
  activeBottomPanelItem: { type: 'result' } | { type: 'table-data'; tabId: string }
  scopedTabs: TableDataTab[]
}) {
  useQueryStore.setState({
    tabs: {
      [QUERY_TAB_ID]: makeTabState({
        connectionId: TEST_CONNECTION_ID,
        status: 'success',
        activeBottomPanelItem: options.activeBottomPanelItem,
      }),
    },
  })
  useWorkspaceStore.setState({
    tabsByConnection: { [TEST_CONNECTION_ID]: options.scopedTabs },
    activeTabByConnection: { [TEST_CONNECTION_ID]: QUERY_TAB_ID },
  })
}

beforeEach(() => {
  useQueryStore.setState({ tabs: {} })
  resetWorkspaceStore()

  vi.spyOn(ResultPanelModule, 'ResultPanel').mockImplementation((props: ResultPanelProps) => (
    <div data-testid="result-panel-mock" data-hide-sub-tabs={String(props.hideSubTabs)}>
      results:{String(props.isActive)}
    </div>
  ))

  vi.spyOn(TableDataTabModule, 'TableDataTab').mockImplementation((props: TableDataTabProps) => (
    <div
      data-testid={`table-data-tab-mock-${props.tab.id}`}
      data-render-mode={String(props.renderMode)}
      data-active={String(props.isActive)}
    >
      {props.tab.label}
    </div>
  ))
})

describe('QueryBottomPanel', () => {
  it('shows result content by default and hides scoped table panels', () => {
    seedQueryBottomPanel({
      activeBottomPanelItem: { type: 'result' },
      scopedTabs: [scopedTableTab(USERS_TABLE_TAB_ID, 'users')],
    })

    render(<QueryBottomPanel queryTabId={QUERY_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const resultTabPanel = screen.getByTestId('query-bottom-panel-results')
    expect(resultTabPanel).toHaveAttribute('id', 'result-tabpanel-query-1-0')
    expect(resultTabPanel).toHaveAttribute('aria-labelledby', 'result-query-1-0')
    expect(resultTabPanel).toBeVisible()
    expect(screen.getByTestId('result-panel-mock')).toHaveAttribute('data-hide-sub-tabs', 'true')
    const hiddenTablePanel = screen.getByTestId('query-bottom-panel-table-table-1')
    expect(hiddenTablePanel).toHaveAttribute('hidden')
    expect(hiddenTablePanel).not.toBeVisible()
    expect(screen.getByTestId('table-data-tab-mock-table-1')).toHaveAttribute(
      'data-active',
      'false'
    )
  })

  it('shows bottom-panel table content and resets to results when scoped tab disappears', async () => {
    seedQueryBottomPanel({
      activeBottomPanelItem: { type: 'table-data', tabId: USERS_TABLE_TAB_ID },
      scopedTabs: [
        scopedTableTab(USERS_TABLE_TAB_ID, 'users'),
        scopedTableTab(ORDERS_TABLE_TAB_ID, 'orders'),
      ],
    })

    const { rerender } = render(
      <QueryBottomPanel queryTabId={QUERY_TAB_ID} connectionId={TEST_CONNECTION_ID} />
    )

    expect(screen.getByTestId('query-bottom-panel-results')).toHaveAttribute('hidden')
    expect(screen.getByTestId('query-bottom-panel-results')).not.toBeVisible()
    expect(screen.getByTestId('query-bottom-panel-table-table-1')).toBeVisible()
    expect(screen.getByTestId('table-data-tab-mock-table-1')).toHaveAttribute('data-active', 'true')
    expect(screen.getByTestId('table-data-tab-mock-table-1')).toHaveAttribute(
      'data-render-mode',
      'bottom-panel'
    )

    act(() => {
      useWorkspaceStore.setState({
        tabsByConnection: {
          [TEST_CONNECTION_ID]: [scopedTableTab(ORDERS_TABLE_TAB_ID, 'orders')],
        },
      })
      rerender(<QueryBottomPanel queryTabId={QUERY_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    })

    await waitFor(() => {
      expect(useQueryStore.getState().tabs[QUERY_TAB_ID]?.activeBottomPanelItem).toEqual({
        type: 'result',
      })
    })
  })

  it('keeps inactive scoped table-data tabs mounted while the query tab is active', () => {
    seedQueryBottomPanel({
      activeBottomPanelItem: { type: 'table-data', tabId: USERS_TABLE_TAB_ID },
      scopedTabs: [
        scopedTableTab(USERS_TABLE_TAB_ID, 'users'),
        scopedTableTab(ORDERS_TABLE_TAB_ID, 'orders'),
      ],
    })

    render(<QueryBottomPanel queryTabId={QUERY_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    expect(screen.getByTestId('query-bottom-panel-table-table-1')).not.toHaveAttribute('hidden')
    expect(screen.getByTestId('query-bottom-panel-table-table-1')).toBeVisible()
    expect(screen.getByTestId('query-bottom-panel-table-table-2')).toHaveAttribute('hidden')
    expect(screen.getByTestId('query-bottom-panel-table-table-2')).not.toBeVisible()
    expect(screen.getByTestId('table-data-tab-mock-table-1')).toHaveAttribute('data-active', 'true')
    expect(screen.getByTestId('table-data-tab-mock-table-2')).toHaveAttribute(
      'data-active',
      'false'
    )
  })

  it('renders a real panel target for each result tab and only mounts the active result content', () => {
    useQueryStore.setState({
      tabs: {
        [QUERY_TAB_ID]: makeTabState({
          connectionId: TEST_CONNECTION_ID,
          status: 'success',
          activeResultIndex: 1,
          activeBottomPanelItem: { type: 'result' },
          results: [
            { ...makeTabState({}).results[0] },
            { ...makeTabState({}).results[0], ...withRows([[SECOND_RESULT_VALUE]]) },
          ],
        }),
      },
    })
    useWorkspaceStore.setState({
      tabsByConnection: { [TEST_CONNECTION_ID]: [] },
      activeTabByConnection: { [TEST_CONNECTION_ID]: QUERY_TAB_ID },
    })

    render(<QueryBottomPanel queryTabId={QUERY_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    const resultPanels = screen.getAllByRole('tabpanel', { hidden: true })
    expect(resultPanels.map((panel) => panel.id)).toEqual([
      'result-tabpanel-query-1-0',
      'result-tabpanel-query-1-1',
    ])
    const inactiveResultPanel = screen.getByTestId('query-bottom-panel-result-0')
    expect(inactiveResultPanel).toHaveAttribute('hidden')
    expect(inactiveResultPanel).not.toBeVisible()
    const activeResultPanel = screen.getByTestId('query-bottom-panel-results')
    expect(activeResultPanel).toHaveAttribute('id', 'result-tabpanel-query-1-1')
    expect(activeResultPanel).toBeVisible()
    expect(screen.getAllByTestId('result-panel-mock').map((panel) => panel.textContent)).toEqual([
      'results:true',
    ])
  })

  it('does not keep scoped table-data content mounted for inactive query tabs', () => {
    seedQueryBottomPanel({
      activeBottomPanelItem: { type: 'table-data', tabId: USERS_TABLE_TAB_ID },
      scopedTabs: [scopedTableTab(USERS_TABLE_TAB_ID, 'users')],
    })

    render(
      <QueryBottomPanel
        queryTabId={QUERY_TAB_ID}
        connectionId={TEST_CONNECTION_ID}
        isActive={false}
      />
    )

    expect(screen.getByTestId('query-bottom-panel-table-table-1')).toHaveAttribute('hidden')
    expect(screen.queryByTestId('table-data-tab-mock-table-1')).not.toBeInTheDocument()
  })
})
