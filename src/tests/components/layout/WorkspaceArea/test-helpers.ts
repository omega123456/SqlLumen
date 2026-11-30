import { expect } from 'vitest'
import { act, screen, waitFor } from '@testing-library/react'
import { useConnectionStore } from '../../../../stores/connection-store'
import { useQueryStore } from '../../../../stores/query-store'
import { useTableDataStore } from '../../../../stores/table-data-store'
import { useTableDesignerStore } from '../../../../stores/table-designer-store'
import type { ActiveConnection } from '../../../../types/connection'
import {
  makeActiveConnection,
  makeSavedConnection,
  resetConnectionStore,
} from '../../../helpers/connection-test-utils'
import { resetWorkspaceStore } from '../../../helpers/workspace-test-utils'

export const REORDERED_LAST_SLOT_INDEX = 2

export function makeActiveConnectionFor(sessionId: string): ActiveConnection {
  return makeActiveConnection({
    id: sessionId,
    profile: makeSavedConnection({ id: sessionId, name: `DB ${sessionId}` }),
  })
}

export function resetWorkspaceAreaStores(): void {
  resetConnectionStore()
  resetWorkspaceStore()
  useQueryStore.setState({ tabs: {} })
  useTableDataStore.setState({ tabs: {} })
  useTableDesignerStore.setState({ tabs: {} })
}

export async function waitForWorkspaceTableDataSettled(options: { waitForLoad?: boolean } = {}) {
  const { waitForLoad = true } = options
  await waitFor(() => {
    expect(screen.getByTestId('table-data-tab')).toBeInTheDocument()
  })
  const isLoading = screen.queryByText('Loading table data...') !== null
  if (waitForLoad && isLoading) {
    await waitFor(() => {
      expect(screen.queryByText('Loading table data...')).not.toBeInTheDocument()
    })
  }
  await act(async () => {})
}

export async function waitForWorkspaceTableDesignerSettled() {
  await waitFor(() => {
    expect(screen.getByTestId('table-designer-tab')).toBeInTheDocument()
  })
  if (screen.queryByTestId('table-designer-loading')) {
    await waitFor(() => {
      expect(screen.queryByTestId('table-designer-loading')).not.toBeInTheDocument()
    })
  }
  await act(async () => {})
}

export function seedSingleConnection(connectionId: string): void {
  const conn = makeActiveConnection()
  useConnectionStore.setState({
    activeConnections: { [connectionId]: conn },
    activeTabId: connectionId,
  })
}
