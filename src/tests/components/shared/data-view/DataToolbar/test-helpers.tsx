import { render } from '@testing-library/react'
import { DataToolbar } from '../../../../../components/shared/data-view/DataToolbar'
import { queryDataViewSource } from '../../../../../components/query-editor/result-panel/query-data-view-source'
import { queryToolbarReadiness } from '../../../../../components/query-editor/result-panel/result-panel-model'
import { useQueryStore, querySurfaceRef, getActiveResult } from '../../../../../stores/query-store'
import { useToastStore } from '../../../../../stores/toast-store'
import { useConnectionStore } from '../../../../../stores/connection-store'
import {
  makeTabState,
  type MakeTabStateOverrides,
  mergedTabStateOverrides,
} from '../../../../helpers/query-test-utils'
import {
  makeEditTable,
  makePrimaryKey,
  makeTableColumnMeta,
} from '../../../../helpers/column-meta-fixtures'
import { TEST_CONNECTION_ID } from '../../../../helpers/test-constants'
import { TOOLBAR_TAB_ID, CLOSED_FILTER } from './test-constants'

/** Helper to set up store state for a tab. */
export function setupTabState(tabId: string, overrides: MakeTabStateOverrides = {}) {
  useQueryStore.setState({
    tabs: {
      [tabId]: makeTabState(overrides),
    },
  })
}

/** Renders the query route's toolbar with the readiness the result panel derives. */
export function renderToolbar() {
  const ref = querySurfaceRef(TOOLBAR_TAB_ID, 0)
  const result = getActiveResult(useQueryStore.getState().tabs[TOOLBAR_TAB_ID])
  return render(
    <DataToolbar
      source={queryDataViewSource({ ref: ref, isActive: true, isTruncated: false, canEdit: true })}
      editTarget={null}
      filter={CLOSED_FILTER}
      readiness={queryToolbarReadiness(result, result.resultStatus)}
    />
  )
}

export function setUpDataToolbarTest(): void {
  useQueryStore.setState({ tabs: {} })
  useToastStore.setState({ toasts: [] })
  useConnectionStore.setState({ activeConnections: {} })
}

export const tabId = TOOLBAR_TAB_ID
export const connectionId = TEST_CONNECTION_ID

export function setupInsertableTab(overrides: MakeTabStateOverrides = {}) {
  setupTabState(
    tabId,
    mergedTabStateOverrides(
      {
        status: 'success',
        view: {
          slot: {
            columns: [
              { name: 'id', dataType: 'INT' },
              { name: 'name', dataType: 'VARCHAR' },
            ],
            connectionId: TEST_CONNECTION_ID,
          },
          selection: { rowIndex: 0 },
          editTarget: {
            tableName: 'users',
            editableColumns: new Map([
              [0, false],
              [1, true],
            ]),
            bindings: new Map([
              [0, 'id'],
              [1, 'name'],
            ]),
            boundIndexByName: new Map([
              ['id', 0],
              ['name', 1],
            ]),
            tables: {
              users: makeEditTable({
                database: 'app',
                table: 'users',
                columns: [
                  makeTableColumnMeta({
                    name: 'id',
                    dataType: 'INT',
                    isNullable: false,
                    isPrimaryKey: true,
                    isAutoIncrement: true,
                  }),
                  makeTableColumnMeta({ name: 'name', dataType: 'VARCHAR' }),
                ],
                primaryKey: makePrimaryKey(['id'], { hasAutoIncrement: false }),
              }),
            },
          },
        },
        rows: [[1, 'Alice']],
      },
      overrides
    )
  )
}
