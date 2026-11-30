import { type ConnectionTreeState } from '../../stores/schema-store'
import { databaseNodeId } from '../../stores/schema-store/node-ids'
import type { TreeNode } from '../../types/schema'

const ROOT_PARENT_ID = '__root__'

function compareNodeLabels(nodes: Record<string, TreeNode>) {
  return (leftId: string, rightId: string): number => {
    const leftNode = nodes[leftId]
    const rightNode = nodes[rightId]
    if (!leftNode) return 0
    if (!rightNode) return 0
    return leftNode.label.localeCompare(rightNode.label)
  }
}

export function buildChildIndex(nodes: Record<string, TreeNode>): Record<string, string[]> {
  const index: Record<string, string[]> = {}
  for (const [nodeId, node] of Object.entries(nodes)) {
    const parentId = node.parentId ?? ROOT_PARENT_ID
    const siblings = index[parentId] ?? []
    siblings.push(nodeId)
    index[parentId] = siblings
  }
  const comparator = compareNodeLabels(nodes)
  for (const siblings of Object.values(index)) {
    siblings.sort(comparator)
  }
  return index
}

export function connectionStateWith(
  overrides: Partial<ConnectionTreeState> = {}
): ConnectionTreeState {
  const nodes = overrides.nodes ?? {}
  return {
    nodes: nodes,
    childIdsByParentId: overrides.childIdsByParentId ?? buildChildIndex(nodes),
    expandedNodes: overrides.expandedNodes ?? new Set(),
    loadingNodes: overrides.loadingNodes ?? new Set(),
    selectedNodeId: overrides.selectedNodeId ?? null,
    filterText: overrides.filterText ?? '',
    loadGeneration: overrides.loadGeneration ?? 0,
  }
}

export function databaseNode(name: string, overrides: Partial<TreeNode> = {}): TreeNode {
  return {
    id: databaseNodeId(name),
    label: name,
    type: 'database',
    parentId: null,
    hasChildren: true,
    isLoaded: false,
    databaseName: name,
    ...overrides,
  }
}
