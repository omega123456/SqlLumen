import { describe, it, expect } from 'vitest'
import {
  buildAliasMap,
  buildAliasMapFromText,
} from '../../../components/query-editor/alias-resolver'
import { makeParsedEntity } from '../../helpers/monaco-fakes'

describe('buildAliasMap', () => {
  it('skips unqualified alias when activeDatabase is null', () => {
    const entities = [makeParsedEntity({ text: 'table', aliasText: 't', isContainCaret: true })]
    const map = buildAliasMap(entities, null)
    expect(map.size).toBe(0)
  })

  it('skips entities with empty text', () => {
    const entities = [makeParsedEntity({ text: '', aliasText: 't', isContainCaret: true })]
    const map = buildAliasMap(entities, 'ecommerce_db')
    expect(map.size).toBe(0)
  })

  it('ignores aliases of other statements when the caret statement declares none', () => {
    const entities = [
      makeParsedEntity({ text: 'shop.property', aliasText: 'p', isContainCaret: false }),
      makeParsedEntity({ text: 'shop.orders', aliasText: null, isContainCaret: true }),
    ]
    const map = buildAliasMap(entities, 'ecommerce_db')
    expect(map.size).toBe(0)
  })
})

describe('buildAliasMapFromText', () => {
  it('returns empty map for empty text', () => {
    const map = buildAliasMapFromText('', 'ecommerce_db')
    expect(map.size).toBe(0)
  })

  it('skips ON keyword as alias', () => {
    const map = buildAliasMapFromText('SELECT * FROM users ON id = 1', 'ecommerce_db')
    expect(map.has('on')).toBe(false)
  })

  it('skips when activeDatabase is null for unqualified tables', () => {
    const map = buildAliasMapFromText('SELECT * FROM users t WHERE t.id = 1', null)
    expect(map.size).toBe(0)
  })
})
