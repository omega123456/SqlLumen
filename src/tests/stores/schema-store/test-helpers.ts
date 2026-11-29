import { useSchemaStore, makeNodeId, SCHEMA_CATEGORIES } from '../../../stores/schema-store'

export const CATEGORY_LABELS = SCHEMA_CATEGORIES.map((category) => category.label)

export function expandedMydbNodeIds(): string[] {
  return [
    makeNodeId('database', 'mydb', 'mydb'),
    ...SCHEMA_CATEGORIES.map((category) => makeNodeId('category', 'mydb', category.type)),
    makeNodeId('table', 'mydb', 'users'),
    makeNodeId('table', 'mydb', 'orders'),
  ]
}

export function setUpSchemaStoreTest(): void {
  useSchemaStore.setState({
    connectionStates: {},
  })
}
