import { useSchemaStore, makeNodeId } from '../../../../stores/schema-store'
import type { TreeNode as TreeNodeType } from '../../../../types/schema'
import { connectionStateWith } from '../../../helpers/schema-tree-fixtures'
import { TEST_DATABASE } from '../../../helpers/test-constants'

export function makeTreeNode(overrides: Partial<TreeNodeType> = {}): TreeNodeType {
  return {
    id: makeNodeId('table', TEST_DATABASE, 'users'),
    label: 'users',
    type: 'table',
    parentId: null,
    hasChildren: true,
    isLoaded: false,
    ...overrides,
  }
}

export const CONN_ID = 'conn-test'

export function setNodes(
  nodes: Record<string, TreeNodeType>,
  opts?: { expanded?: Set<string>; loading?: Set<string> }
) {
  useSchemaStore.setState({
    connectionStates: {
      [CONN_ID]: connectionStateWith({
        nodes: nodes,
        expandedNodes: opts?.expanded ?? new Set(),
        loadingNodes: opts?.loading ?? new Set(),
      }),
    },
  })
}

export function setUpTreeNodeTest(): void {
  useSchemaStore.setState({
    connectionStates: {},
  })
}
