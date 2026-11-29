import { vi } from 'vitest'
import { act } from '@testing-library/react'
import { useSchemaStore } from '../../../../stores/schema-store'
import { useSettingsStore, SETTINGS_DEFAULTS } from '../../../../stores/settings-store'
import { connectionStateWith } from '../../../helpers/schema-tree-fixtures'
import { resetSettingsStore } from '../../../helpers/settings-test-utils'
import { resetWorkspaceStore } from '../../../helpers/workspace-test-utils'
import type { TreeNode as TreeNodeType } from '../../../../types/schema'
import { CONTEXT_MENU_NODE_IDS, CONTEXT_MENU_NODES } from './ObjectBrowserContextMenu.fixtures'

export const CONN_ID = 'conn-test'

export function setNodes(
  nodes: Record<string, TreeNodeType>,
  opts?: { expanded?: Set<string>; loading?: Set<string> }
) {
  act(() => {
    useSchemaStore.setState({
      connectionStates: {
        [CONN_ID]: connectionStateWith({
          nodes: nodes,
          expandedNodes: opts?.expanded ?? new Set(),
          loadingNodes: opts?.loading ?? new Set(),
        }),
      },
    })
  })
}

export function makeNodes() {
  return { ...CONTEXT_MENU_NODE_IDS, nodes: structuredClone(CONTEXT_MENU_NODES) }
}

export function setBottomPanelSetting(enabled: boolean) {
  act(() => {
    useSettingsStore.setState((state) => ({
      ...state,
      settings: {
        ...SETTINGS_DEFAULTS,
        ...state.settings,
        'results.tableTabsInBottomPanel': enabled ? 'true' : 'false',
      },
      pendingChanges: {},
    }))
  })
}

export function setUpContextMenuTest(): void {
  vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(() => Promise.resolve())
  act(() => {
    resetWorkspaceStore({ visibleConnectionSessionId: CONN_ID })
    useSchemaStore.setState({
      connectionStates: {},
      refreshDatabase: vi.fn().mockResolvedValue(undefined),
      refreshAll: vi.fn().mockResolvedValue(undefined),
    })
    resetSettingsStore()
  })
}
