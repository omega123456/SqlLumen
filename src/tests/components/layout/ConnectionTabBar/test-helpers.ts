import { useThemeStore } from '../../../../stores/theme-store'
import { useConnectionStore } from '../../../../stores/connection-store'
import { useConnectionsPageStore } from '../../../../stores/connections-page-store'
import { setupMatchMedia } from '../../../helpers/mock-match-media'
import {
  makeActiveConnection,
  makeSavedConnection,
  resetConnectionStore,
} from '../../../helpers/connection-test-utils'
import type { ActiveConnection } from '../../../../types/connection'

export const SESSION_TABS: Record<string, ActiveConnection> = {
  'sess-1': makeActiveConnection({
    id: 'sess-1',
    profile: makeSavedConnection({ name: 'One' }),
  }),
  'sess-2': makeActiveConnection({
    id: 'sess-2',
    profile: makeSavedConnection({ id: 'conn-2', name: 'Two' }),
  }),
  'sess-3': makeActiveConnection({
    id: 'sess-3',
    profile: makeSavedConnection({ id: 'conn-3', name: 'Three' }),
  }),
}

export function seedSessionTabs(activeConnectionOrder: string[]): void {
  const activeConnections = Object.fromEntries(
    activeConnectionOrder.map((sessionId) => [sessionId, SESSION_TABS[sessionId]])
  )
  useConnectionStore.setState({
    activeConnections: activeConnections,
    activeConnectionOrder: activeConnectionOrder,
    activeTabId: 'sess-1',
  })
}

export function resetConnectionTabBarState(): void {
  useThemeStore.setState({ theme: 'light', resolvedTheme: 'light' })
  resetConnectionStore()
  useConnectionsPageStore.getState().closePage()
  document.documentElement.classList.remove('dark')
  setupMatchMedia(false)
}
