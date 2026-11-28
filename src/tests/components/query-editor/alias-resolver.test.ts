import { describe, it, expect } from 'vitest'
import { EntityContextType, StmtContextType } from 'dt-sql-parser'
import type { CommonEntityContext } from 'monaco-sql-languages'
import {
  buildAliasMap,
  buildAliasMapFromText,
} from '../../../components/query-editor/alias-resolver'

// ---------------------------------------------------------------------------
// Helper to build mock entities for testing
// ---------------------------------------------------------------------------

const STATEMENT_END_INDEX = 100

function makeEntity(
  text: string,
  aliasText: string | null,
  isContainCaret = false
): CommonEntityContext {
  return {
    entityContextType: EntityContextType.TABLE,
    text: text,
    position: {
      startIndex: 0,
      endIndex: text.length,
      line: 1,
      startColumn: 1,
      endColumn: text.length + 1,
      startTokenIndex: 0,
      endTokenIndex: 0,
    },
    belongStmt: {
      stmtContextType: StmtContextType.SELECT_STMT,
      position: {
        startIndex: 0,
        endIndex: STATEMENT_END_INDEX,
        startLine: 1,
        endLine: 1,
        startColumn: 1,
        endColumn: STATEMENT_END_INDEX,
        startTokenIndex: 0,
        endTokenIndex: 0,
      },
      rootStmt: null,
      parentStmt: null,
      isContainCaret: isContainCaret,
      scopeDepth: 0,
      text: '',
    },
    isAccessible: null,
    relatedEntities: null,
    _comment: null,
    _alias: aliasText
      ? {
          text: aliasText,
          line: 1,
          startIndex: 0,
          endIndex: aliasText.length,
          startColumn: text.length + 2,
          endColumn: text.length + 2 + aliasText.length,
        }
      : null,
  }
}

// ---------------------------------------------------------------------------
// buildAliasMap tests
// ---------------------------------------------------------------------------

describe('buildAliasMap', () => {
  it('skips unqualified alias when activeDatabase is null', () => {
    const entities = [makeEntity('table', 't', true)]
    const map = buildAliasMap(entities, null)
    expect(map.size).toBe(0)
  })

  it('skips entities with empty text', () => {
    const entities = [makeEntity('', 't', true)]
    const map = buildAliasMap(entities, 'ecommerce_db')
    expect(map.size).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// buildAliasMapFromText tests (text-based fallback)
// ---------------------------------------------------------------------------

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
