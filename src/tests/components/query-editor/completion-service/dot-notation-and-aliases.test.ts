import { resetModelConnections } from '../../../../components/query-editor/completion-service'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { makeParsedEntity } from '../../../helpers/monaco-fakes'
import { registerModelConnection } from '../../../../components/query-editor/completion-service'
import { EntityContextType } from 'dt-sql-parser'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  getLabel,
  atEndOf,
  buildSuggestions,
  buildEntity,
  callService,
  READY_CACHE,
  READY_CACHE_WITH_EMPTY_DB,
  mockGetCache,
  setActiveConnectionDatabase,
  setUpCompletionServiceTest,
} from './test-helpers'

beforeEach(() => {
  setUpCompletionServiceTest()
})
afterEach(() => {
  resetModelConnections()
})

describe('completionService — dot notation (db.)', () => {
  it('returns tables and functions for a database when db. is typed in the SELECT list', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT app_db.',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
        keywords: [],
      }),
      entities: null,
      triggerChar: '.',
    })

    const labels = items.map(getLabel)

    expect(labels).toContain('users')
    expect(labels).toContain('products')
    expect(labels).toContain('get_user_count')
    expect(labels).not.toContain('sp_cleanup')
  })

  it('returns procedures only for a database when db. is typed after CALL', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'CALL app_db.',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.PROCEDURE, wordRanges: [] }],
        keywords: [],
      }),
      entities: null,
      triggerChar: '.',
    })

    const labels = items.map(getLabel)

    expect(labels).toContain('sp_cleanup')
    expect(labels).not.toContain('get_user_count')
    expect(labels).not.toContain('users')
    expect(labels).not.toContain('products')
  })

  it('does not fall back to broad CALL suggestions when a matched database has no procedures', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE_WITH_EMPTY_DB)

    const items = await callService({
      text: 'CALL empty_db.',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.PROCEDURE, wordRanges: [] }],
        keywords: [],
      }),
      entities: null,
      triggerChar: '.',
    })

    expect(items).toEqual([])
  })
})

describe('completionService — dot notation (table.)', () => {
  it('does not return columns for invalid FROM table-dot syntax', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT * FROM users.',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
        keywords: [],
      }),
      entities: null,
      triggerChar: '.',
    })

    expect(items.map(getLabel)).toEqual([])
  })
})

describe('completionService — multiple syntax types', () => {
  it('handles both DATABASE and TABLE syntax in a single suggestions object', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT * FROM ',
      suggestions: buildSuggestions({
        syntax: [
          { syntaxContextType: EntityContextType.DATABASE, wordRanges: [] },
          { syntaxContextType: EntityContextType.TABLE, wordRanges: [] },
        ],
        keywords: ['FROM'],
      }),
    })
    const labels = items.map(getLabel)
    // Databases
    expect(labels).toContain('app_db')
    expect(labels).toContain('analytics_db')
    // Keywords
    expect(labels).toContain('FROM')
  })
})

// ---------------------------------------------------------------------------
// Alias resolution integration tests
// ---------------------------------------------------------------------------

describe('completionService — alias resolution via dot notation', () => {
  it('returns columns for an aliased table (unqualified alias with activeDatabase)', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)
    setActiveConnectionDatabase('app_db')

    const entities = [
      makeParsedEntity({
        entityContextType: EntityContextType.TABLE,
        text: 'users',
        aliasText: 't',
        isContainCaret: true,
      }),
    ]
    const items = await callService({
      text: 'SELECT * FROM users t WHERE t.',
      suggestions: buildSuggestions({ syntax: [], keywords: [] }),
      entities: entities,
      triggerChar: '.',
    })
    const labels = items.map(getLabel)
    expect(labels).toContain('id')
    expect(labels).toContain('email')
    expect(labels).toContain('name')
    // Should NOT include columns from other tables
    expect(labels).not.toContain('title')
    expect(labels).not.toContain('event_id')
  })

  it('returns columns for a cross-database alias (analytics_db.events)', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)
    setActiveConnectionDatabase('app_db')

    const entities = [
      makeParsedEntity({
        entityContextType: EntityContextType.TABLE,
        text: 'analytics_db.events',
        aliasText: 'e',
        isContainCaret: true,
      }),
    ]
    const items = await callService({
      text: 'SELECT * FROM analytics_db.events e WHERE e.',
      position: atEndOf('SELECT * FROM analytics_db.events e WHERE e.'),
      suggestions: buildSuggestions({ syntax: [], keywords: [] }),
      entities: entities,
      triggerChar: '.',
    })
    const labels = items.map(getLabel)
    expect(labels).toContain('event_id')
    expect(labels).toContain('event_type')
    // Should NOT include columns from app_db tables
    expect(labels).not.toContain('email')
    expect(labels).not.toContain('title')
  })

  it('falls through to db/table matching when word before dot is not an alias', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)
    setActiveConnectionDatabase('app_db')

    // Entity with alias 't', but we type 'app_db.' — should suggest tables, not alias columns
    const entities = [
      makeParsedEntity({
        entityContextType: EntityContextType.TABLE,
        text: 'users',
        aliasText: 't',
        isContainCaret: true,
      }),
    ]
    const items = await callService({
      text: 'SELECT * FROM app_db.',
      suggestions: buildSuggestions({ syntax: [], keywords: [] }),
      entities: entities,
      triggerChar: '.',
    })
    const labels = items.map(getLabel)
    // Should suggest tables from app_db, not columns
    expect(labels).toContain('users')
    expect(labels).toContain('products')
  })

  it('returns empty when alias resolves but database/table not in cache', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)
    setActiveConnectionDatabase('nonexistent_db')

    // Entity references a table not in the cache
    const entities = [
      makeParsedEntity({
        entityContextType: EntityContextType.TABLE,
        text: 'missing_table',
        aliasText: 't',
        isContainCaret: true,
      }),
    ]
    const items = await callService({
      text: 'SELECT t.',
      suggestions: buildSuggestions({ syntax: [], keywords: [] }),
      entities: entities,
      triggerChar: '.',
    })
    // No columns found for nonexistent_db.missing_table, falls through
    expect(items).toEqual([])
  })
})

describe('completionService — derived-table alias via dot notation', () => {
  function connectToAppDb() {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)
    setActiveConnectionDatabase('app_db')
  }

  function cteEntity(columnTexts: string[]) {
    return {
      ...makeParsedEntity({
        entityContextType: EntityContextType.TABLE,
        text: 'recent',
        aliasText: 'r',
        isContainCaret: true,
      }),
      declareType: 1,
      relatedEntities: [
        {
          entityContextType: EntityContextType.QUERY_RESULT,
          text: columnTexts.join(', '),
          columns: columnTexts.map((text) => ({ entityContextType: 'column', text: text })),
          relatedEntities: [buildEntity(EntityContextType.TABLE, 'users')],
        },
      ],
    }
  }

  it('suggests the CTE select-list columns instead of looking the CTE up in the schema', async () => {
    connectToAppDb()

    const sql = 'WITH recent AS (SELECT id, email FROM users) SELECT * FROM recent r WHERE r.'
    const items = await callService({
      text: sql,
      suggestions: buildSuggestions(),
      entities: [cteEntity(['id', 'email'])],
      triggerChar: '.',
    })

    expect(items.map(getLabel)).toEqual(['id', 'email'])
  })

  it('expands a wildcard select list into the source table columns without duplicates', async () => {
    connectToAppDb()

    const sql = 'WITH recent AS (SELECT id, * FROM users) SELECT * FROM recent r WHERE r.'
    const items = await callService({
      text: sql,
      suggestions: buildSuggestions(),
      entities: [cteEntity(['id', '*'])],
      triggerChar: '.',
    })

    expect(items.map(getLabel)).toEqual(['id', 'email', 'name'])
  })
})

describe('completionService — text-based alias fallback (entities null)', () => {
  it('resolves alias from SQL text when entities are null', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)
    setActiveConnectionDatabase('app_db')

    // entities is null (parser didn't produce entities) but SQL text has alias
    const items = await callService({
      text: 'SELECT * FROM users t WHERE t.',
      suggestions: buildSuggestions({ syntax: [], keywords: [] }),
      entities: null,
      triggerChar: '.',
    })
    const labels = items.map(getLabel)
    expect(labels).toContain('id')
    expect(labels).toContain('email')
    expect(labels).toContain('name')
  })

  it('resolves cross-database alias from SQL text when entities are null', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)
    setActiveConnectionDatabase('app_db')

    const items = await callService({
      text: 'SELECT * FROM analytics_db.events e WHERE e.',
      position: atEndOf('SELECT * FROM analytics_db.events e WHERE e.'),
      suggestions: buildSuggestions({ syntax: [], keywords: [] }),
      entities: null,
      triggerChar: '.',
    })
    const labels = items.map(getLabel)
    expect(labels).toContain('event_id')
    expect(labels).toContain('event_type')
  })

  it('resolves aliases declared later in the same statement when editing the SELECT list', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)
    setActiveConnectionDatabase('app_db')

    const items = await callService({
      text: 'SELECT u. FROM users u',
      position: atEndOf('SELECT u.'),
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
        keywords: [],
      }),
      entities: null,
      triggerChar: '.',
    })

    const labels = items.map(getLabel)
    expect(labels).toContain('id')
    expect(labels).toContain('email')
    expect(labels).toContain('name')
    expect(labels).not.toContain('title')
    expect(labels).not.toContain('event_id')
  })
})
