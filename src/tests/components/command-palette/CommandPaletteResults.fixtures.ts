import type { PaletteSearchResult } from '../../../lib/command-palette-search'

export const DEFAULT_PALETTE_RESULT: PaletteSearchResult = {
  database: 'analytics',
  objectType: 'table',
  name: 'users',
  score: 0.1,
  matchIndices: [],
  recentRank: null,
}

export const USERS_FUZZY_MATCH_INDICES: PaletteSearchResult['matchIndices'] = [
  [0, 1],
  [4, 4],
]
