import { act } from '@testing-library/react'
import { vi } from 'vitest'
import { hydrateFromSnapshot } from '../../../../components/query-editor/schema-metadata-cache'
import { useCommandPaletteStore } from '../../../../stores/command-palette-store'
import { useConnectionStore } from '../../../../stores/connection-store'
import { useCommandPaletteRecentsStore } from '../../../../stores/command-palette-recents-store'
import { useQueryStore } from '../../../../stores/query-store'
import type { ActiveConnection } from '../../../../types/connection'
import type { TableDataTab } from '../../../../types/schema'
import {
  makeActiveConnection,
  makeSavedConnection,
  resetConnectionStore,
} from '../../../helpers/connection-test-utils'
import { resetWorkspaceStore } from '../../../helpers/workspace-test-utils'
import { tableTab } from '../../../helpers/workspace-tab-fixtures'
import { ipc } from '../../../ipc-mock'
import * as ObjectActivationModule from '../../../../lib/object-activation'
import type { PaletteColumnTarget, PaletteObjectTarget } from '../../../../lib/object-activation'
import { ORDERS_SNAPSHOT } from './CommandPalette.fixtures'

export const SEARCH_DEBOUNCE_ADVANCE_MS = 85
export const MAX_NAVIGATION_ATTEMPTS = 6

export const activateObjectFromPaletteMock = vi.fn<
  (target: PaletteObjectTarget) => Promise<void>
>(() => Promise.resolve())
export const activateColumnFromPaletteMock = vi.fn<(target: PaletteColumnTarget) => void>()

export function ordersTableTab(overrides: Partial<TableDataTab> = {}): TableDataTab {
  return tableTab('orders-tab', {
    label: 'orders',
    connectionId: 'session-1',
    databaseName: 'analytics',
    objectName: 'orders',
    ...overrides,
  })
}

export function makePaletteConnection(): ActiveConnection {
  return makeActiveConnection({
    id: 'session-1',
    profile: makeSavedConnection({
      id: 'profile-1',
      name: 'Local',
      hasPassword: false,
      color: null,
    }),
    sessionDatabase: null,
    serverVersion: '8.0.36',
  })
}

export function seedPaletteConnection(snapshot: unknown): void {
  const activeConnection = makePaletteConnection()
  useConnectionStore.setState({
    activeConnections: { 'session-1': activeConnection },
    activeConnectionOrder: ['session-1'],
    activeTabId: 'session-1',
  })
  hydrateFromSnapshot(JSON.stringify(snapshot), 'session-1')
}

export function seedOrdersConnection(): void {
  seedPaletteConnection(ORDERS_SNAPSHOT)
}

export async function advanceSearchDebounce(): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_ADVANCE_MS)
  })
}

export function resetCommandPaletteTestState(): void {
  vi.useRealTimers()
  activateObjectFromPaletteMock.mockReset()
  activateColumnFromPaletteMock.mockReset()
  vi.spyOn(ObjectActivationModule, 'activateObjectFromPalette').mockImplementation(
    activateObjectFromPaletteMock
  )
  vi.spyOn(ObjectActivationModule, 'activateColumnFromPalette').mockImplementation(
    activateColumnFromPaletteMock
  )
  useCommandPaletteStore.setState({ isOpen: false, scopeToTable: false })
  resetConnectionStore()
  useCommandPaletteRecentsStore.setState({
    recentsByProfile: {},
    isInitialized: true,
  })
  resetWorkspaceStore()
  useQueryStore.setState({ tabs: {} })
  ipc.override('set_setting', () => undefined)
}
