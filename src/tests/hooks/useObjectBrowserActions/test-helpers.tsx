import { vi } from 'vitest'
import { render } from '@testing-library/react'
import { type UseObjectBrowserActionsReturn } from '../../../hooks/useObjectBrowserActions'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import { useSchemaStore } from '../../../stores/schema-store'
import { useToastStore } from '../../../stores/toast-store'
import { ipc } from '../../ipc-mock'
import { requireDefined } from '../../helpers/assertion-utils'
import { useQueryStore } from '../../../stores/query-store'
import { getRoutineParameters as getRoutineParametersCache } from '../../../components/query-editor/routine-parameter-cache'
import { hydrateFromSnapshot } from '../../../components/query-editor/schema-metadata-cache'
import { TestHarness } from './test-components'
import { CONN_ID, OLD_DB_NAME, OLD_ROUTINE_NAME } from './test-constants'

export function buildOldDbSchemaSnapshot(): string {
  return JSON.stringify({
    databases: [OLD_DB_NAME],
    tables: { [OLD_DB_NAME]: [{ name: 'users', tableType: 'BASE TABLE' }] },
    columns: {},
    routines: {},
    foreignKeys: {},
    indexes: {},
  })
}

export async function primeOldDbCaches(): Promise<void> {
  ipc.override('get_routine_parameters_with_return_type', () => ({
    found: true,
    parameters: [{ name: '', dataType: 'INT', mode: '', ordinalPosition: 0 }],
  }))
  await getRoutineParametersCache({
    connectionId: CONN_ID,
    database: OLD_DB_NAME,
    routineName: OLD_ROUTINE_NAME,
    routineType: 'function',
  })
  hydrateFromSnapshot(buildOldDbSchemaSnapshot(), CONN_ID)
}

export function renderActions() {
  let current: UseObjectBrowserActionsReturn | undefined
  const { rerender } = render(<TestHarness onResult={(actions) => (current = actions)} />)
  return {
    get result() {
      return requireDefined(current, 'useObjectBrowserActions result')
    },
    rerender: () => rerender(<TestHarness onResult={(actions) => (current = actions)} />),
  }
}

export function setUpObjectBrowserActionsTest(): void {
  resetWorkspaceStore()
  useToastStore.setState({ toasts: [] })
  useSchemaStore.setState({
    connectionStates: {},
    refreshDatabase: vi.fn().mockResolvedValue(undefined),
    refreshAll: vi.fn().mockResolvedValue(undefined),
    refreshCategory: vi.fn().mockResolvedValue(undefined),
  })
  useQueryStore.setState({ tabs: {} })
}
