import Fuse from 'fuse.js'
import type { FuseResult, FuseResultMatch } from 'fuse.js'

const SEARCH_KEYS = ['name', 'description'] as const
const EXACT_MATCH_THRESHOLD = 0
const NAME_KEY = 'name'
const DESCRIPTION_KEY = 'description'

export interface SlashMatchable {
  name: string
  description: string
}

export type SlashMatchRank = 'namePrefix' | 'nameContains' | 'descriptionContains'

const RANK_ORDER: Record<SlashMatchRank, number> = {
  namePrefix: 0,
  nameContains: 1,
  descriptionContains: 2,
}

export interface MatchRange {
  start: number
  length: number
}

export interface SlashMatch<TItem extends SlashMatchable> {
  item: TItem
  rank: SlashMatchRank
  nameRange: MatchRange | null
}

function firstRange(match: FuseResultMatch | undefined): MatchRange | null {
  const first = match?.indices[0]
  if (!first) return null
  const [start, end] = first
  return { start: start, length: end - start + 1 }
}

function findKeyMatch(
  result: FuseResult<SlashMatchable>,
  key: string
): FuseResultMatch | undefined {
  return result.matches?.find((match) => match.key === key)
}

function classify<TItem extends SlashMatchable>(
  result: FuseResult<TItem>,
  query: string
): SlashMatch<TItem> | null {
  const nameMatch = findKeyMatch(result, NAME_KEY)
  const nameRange = firstRange(nameMatch)
  const startsWithQuery = result.item.name.toLowerCase().startsWith(query.toLowerCase())
  if (startsWithQuery) {
    return {
      item: result.item,
      rank: 'namePrefix',
      nameRange: { start: 0, length: query.length },
    }
  }
  if (nameRange) return { item: result.item, rank: 'nameContains', nameRange: nameRange }
  const descriptionMatch = findKeyMatch(result, DESCRIPTION_KEY)
  if (descriptionMatch) {
    return { item: result.item, rank: 'descriptionContains', nameRange: null }
  }
  return null
}

function byRank<TItem extends SlashMatchable>(
  left: SlashMatch<TItem>,
  right: SlashMatch<TItem>
): number {
  return RANK_ORDER[left.rank] - RANK_ORDER[right.rank]
}

function unfiltered<TItem extends SlashMatchable>(items: readonly TItem[]): SlashMatch<TItem>[] {
  return items.map((item) => ({ item: item, rank: 'namePrefix', nameRange: null }))
}

export function matchSlashItems<TItem extends SlashMatchable>(
  items: readonly TItem[],
  query: string
): SlashMatch<TItem>[] {
  const trimmed = query.trim()
  if (trimmed === '') return unfiltered(items)
  const fuse = new Fuse(items, {
    keys: [...SEARCH_KEYS],
    threshold: EXACT_MATCH_THRESHOLD,
    ignoreLocation: true,
    includeMatches: true,
  })
  const matches: SlashMatch<TItem>[] = []
  for (const result of fuse.search(trimmed)) {
    const match = classify(result, trimmed)
    if (match) matches.push(match)
  }
  const inOriginalOrder = matches.sort(
    (left, right) => items.indexOf(left.item) - items.indexOf(right.item)
  )
  return inOriginalOrder.sort(byRank)
}
