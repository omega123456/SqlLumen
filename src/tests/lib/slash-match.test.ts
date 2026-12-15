import { describe, expect, it } from 'vitest'
import { matchSlashItems, type SlashMatch, type SlashMatchable } from '../../lib/slash-match'
import { DATA_MATCHES, E_MATCHES, MATCHABLE_ITEMS, QUERY_MATCHES } from './slash-match.fixtures'

function summarise(matches: SlashMatch<SlashMatchable>[]) {
  return matches.map((match) => ({
    name: match.item.name,
    rank: match.rank,
    nameRange: match.nameRange,
  }))
}

describe('matchSlashItems', () => {
  it('ranks name prefixes, then name matches, then description matches with highlight ranges', () => {
    expect(summarise(matchSlashItems(MATCHABLE_ITEMS, 'e'))).toEqual(E_MATCHES)
    expect(summarise(matchSlashItems(MATCHABLE_ITEMS, 'QUE'))).toEqual(QUERY_MATCHES)
    expect(summarise(matchSlashItems(MATCHABLE_ITEMS, 'data'))).toEqual(DATA_MATCHES)
    expect(matchSlashItems(MATCHABLE_ITEMS, 'zz')).toEqual([])
    expect(matchSlashItems(MATCHABLE_ITEMS, '  ').map((match) => match.item)).toEqual(
      MATCHABLE_ITEMS
    )
  })
})
