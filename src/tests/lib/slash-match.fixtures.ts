import type { SlashMatchable } from '../../lib/slash-match'

export const MATCHABLE_ITEMS: SlashMatchable[] = [
  { name: 'remember', description: 'Save a note to memory' },
  { name: 'check-naming', description: 'Check tables against naming rules' },
  { name: 'explain-slow-query', description: 'Explain why a query is slow' },
  { name: 'pii-scan', description: 'Find personal data' },
]

export const QUERY_MATCHES = [
  { name: 'explain-slow-query', rank: 'nameContains', nameRange: { start: 13, length: 3 } },
]

export const E_MATCHES = [
  { name: 'explain-slow-query', rank: 'namePrefix', nameRange: { start: 0, length: 1 } },
  { name: 'remember', rank: 'nameContains', nameRange: { start: 1, length: 1 } },
  { name: 'check-naming', rank: 'nameContains', nameRange: { start: 2, length: 1 } },
  { name: 'pii-scan', rank: 'descriptionContains', nameRange: null },
]

export const DATA_MATCHES = [{ name: 'pii-scan', rank: 'descriptionContains', nameRange: null }]
