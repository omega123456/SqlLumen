import { render } from '@testing-library/react'
import { EditModeDropdown } from '../../../../components/query-editor/EditModeDropdown'
import { useQueryStore, querySurfaceRef } from '../../../../stores/query-store'
import { useConnectionStore } from '../../../../stores/connection-store'
import type { QueryTableEditInfo } from '../../../../types/schema'
import { makeEditTable, makeTableColumnMeta } from '../../../helpers/column-meta-fixtures'
import {
  makeActiveConnection,
  makeSavedConnection,
  resetConnectionStore,
} from '../../../helpers/connection-test-utils'
import { makeTabState, type MakeTabStateOverrides } from '../../../helpers/query-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'

export const MOCK_TABLE_INFO: QueryTableEditInfo = makeEditTable({
  database: 'test_db',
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
})

export const MOCK_ORDERS_TABLE_INFO: QueryTableEditInfo = makeEditTable({
  database: 'other_db',
  table: 'orders',
  columns: [
    makeTableColumnMeta({
      name: 'id',
      dataType: 'INT',
      isNullable: false,
      isPrimaryKey: true,
      isAutoIncrement: true,
    }),
  ],
})

export function resetEditModeStores() {
  useQueryStore.setState({ tabs: {} })
  resetConnectionStore()
}

export function setupTabState(tabId: string, overrides: MakeTabStateOverrides = {}) {
  useQueryStore.setState({
    tabs: {
      [tabId]: makeTabState(overrides),
    },
  })
}

export function setupConnectionStore(connectionId: string, readOnly = false) {
  useConnectionStore.setState({
    activeConnections: {
      [connectionId]: makeActiveConnection({
        id: connectionId,
        profile: makeSavedConnection({
          id: 'profile-1',
          name: 'Test connection',
          username: 'test',
          defaultDatabase: 'test_db',
          readOnly: readOnly,
        }),
      }),
    },
  })
}

export function renderEditModeDropdown(tabId = TEST_TAB_ID, connectionId = TEST_CONNECTION_ID) {
  return render(
    <EditModeDropdown surfaceRef={querySurfaceRef(tabId, 0)} connectionId={connectionId} />
  )
}
