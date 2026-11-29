import { resetModelConnections } from '../../../../components/query-editor/completion-service'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { languages } from 'monaco-editor'
import { makeParsedEntity } from '../../../helpers/monaco-fakes'
import { registerModelConnection } from '../../../../components/query-editor/completion-service'
import { EntityContextType } from 'dt-sql-parser'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import { SQL_KEYWORDS } from '../../../../components/query-editor/sql-keywords'
import { ALL_CACHED_COLUMN_LABELS, DATABASE_LABELS } from './completion-service.expected'
import {
  getLabel,
  atEndOf,
  buildSuggestions,
  callService,
  READY_CACHE,
  mockGetCache,
  mockUseSchemaStoreGetState,
  setActiveConnectionDatabase,
  setUpCompletionServiceTest,
} from './test-helpers'

beforeEach(() => {
  setUpCompletionServiceTest()
})
afterEach(() => {
  resetModelConnections()
})

// ---------------------------------------------------------------------------
// Issue 3: db.table. dot notation (qualified database prefix)
// ---------------------------------------------------------------------------

describe('completionService — dot notation (db.table.)', () => {
  it('returns columns for db.table. syntax using exact database lookup', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT analytics_db.events.',
      position: atEndOf('SELECT analytics_db.events.'),
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
        keywords: [],
      }),
      entities: null,
      triggerChar: '.',
    })
    const labels = items.map(getLabel)
    // Should include columns from analytics_db.events (exact lookup)
    expect(labels).toContain('event_id')
    expect(labels).toContain('event_type')
    // Should NOT include columns from other tables
    expect(labels).not.toContain('id')
    expect(labels).not.toContain('email')
    expect(labels).not.toContain('title')
  })

  it('falls through to normal completion for db.table. when db.table is not in cache', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT nonexistent_db.fake_table.',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
        keywords: [],
      }),
      entities: null,
      triggerChar: '.',
    })
    // Dot notation returns empty (no match), so normal column flow takes over.
    // With no scoped tables (entities is null), broad fallback returns all columns.
    const colItems = items.filter((item) => item.kind === languages.CompletionItemKind.Field)
    expect(colItems.map(getLabel)).toEqual(ALL_CACHED_COLUMN_LABELS)
  })

  it('single db. prefix still returns tables for that database', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT * FROM app_db.',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.TABLE, wordRanges: [] }],
        keywords: [],
      }),
      entities: null,
      triggerChar: '.',
    })
    const labels = items.map(getLabel)
    expect(labels).toContain('users')
    expect(labels).toContain('products')
    expect(labels).not.toContain('events')
  })

  it('single table. prefix still returns columns (no qualifiedDb)', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT users.',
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
  })

  it('db. prefix returns tables from that database during parse fallback', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT * FROM app_db.',
      suggestions: null,
    })
    const labels = items.map(getLabel)

    expect(labels).toContain('users')
    expect(labels).toContain('products')
    expect(labels).not.toContain('events')
  })

  it('FROM without selected database returns only databases during parse fallback', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT * FROM ',
      suggestions: null,
    })
    const labels = items.map(getLabel)

    expect(labels).toContain('app_db')
    expect(labels).toContain('analytics_db')
    expect(labels).not.toContain('users')
    expect(labels).not.toContain('products')
    expect(labels).not.toContain('events')
  })

  it('FROM parse fallback ranks databases above keywords when no database is selected', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT * FROM ',
      suggestions: null,
    })
    const dbItems = items.filter(
      (item) =>
        item.kind === languages.CompletionItemKind.Module &&
        ['app_db', 'analytics_db'].includes(getLabel(item))
    )
    const keywordItems = items.filter((item) => item.kind === languages.CompletionItemKind.Keyword)

    expect(dbItems.map(getLabel)).toEqual(DATABASE_LABELS)
    expect(keywordItems.map(getLabel)).toEqual(SQL_KEYWORDS)

    for (const item of dbItems) {
      expect(item.sortText).toMatch(/^0_/)
    }

    for (const item of keywordItems) {
      expect(item.sortText).toMatch(/^2_/)
    }
  })

  it('FROM with selected database returns databases plus that database tables during parse fallback', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)
    mockUseSchemaStoreGetState().mockReturnValue({
      connectionStates: {
        [TEST_CONNECTION_ID]: {
          selectedNodeId: 'database:app_db:app_db',
        },
      },
    })

    const items = await callService({
      text: 'SELECT * FROM ',
      suggestions: null,
    })
    const labels = items.map(getLabel)

    expect(labels).toContain('users')
    expect(labels).toContain('products')
    expect(labels).not.toContain('events')
    expect(labels).toContain('analytics_db')
  })

  it('FROM with selected database includes databases and selected tables during parse fallback', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)
    mockUseSchemaStoreGetState().mockReturnValue({
      connectionStates: {
        [TEST_CONNECTION_ID]: {
          selectedNodeId: 'database:analytics_db:analytics_db',
        },
      },
    })

    const items = await callService({
      text: 'SELECT * FROM ',
      suggestions: null,
    })
    const labels = items.map(getLabel)

    expect(labels).toContain('analytics_db')
    expect(labels).toContain('app_db')
    expect(labels).toContain('events')
    expect(labels).not.toContain('users')

    const databaseItems = items.filter((item) => item.kind === languages.CompletionItemKind.Module)
    const tableItems = items.filter((item) => item.kind === languages.CompletionItemKind.Class)
    const keywordItems = items.filter((item) => item.kind === languages.CompletionItemKind.Keyword)

    expect(databaseItems.every((item) => item.sortText.startsWith('0_'))).toBe(true)
    expect(tableItems.every((item) => item.sortText.startsWith('0_'))).toBe(true)
    expect(keywordItems.every((item) => item.sortText.startsWith('2_'))).toBe(true)
  })

  it('FROM ignores defaultDatabase during parse fallback when no tree node is selected', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)
    setActiveConnectionDatabase('app_db')

    const items = await callService({
      text: 'SELECT * FROM ',
      suggestions: null,
    })
    const labels = items.map(getLabel)

    expect(labels).toContain('app_db')
    expect(labels).toContain('analytics_db')
    expect(labels).not.toContain('users')
    expect(labels).not.toContain('products')
    expect(labels).not.toContain('events')
  })

  it('selected node database overrides defaultDatabase during parse fallback while still listing databases', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)
    setActiveConnectionDatabase('app_db')
    mockUseSchemaStoreGetState().mockReturnValue({
      connectionStates: {
        [TEST_CONNECTION_ID]: {
          selectedNodeId: 'category:analytics_db:table',
        },
      },
    })

    const items = await callService({
      text: 'SELECT * FROM ',
      suggestions: null,
    })
    const labels = items.map(getLabel)

    expect(labels).toContain('events')
    expect(labels).not.toContain('users')
    expect(labels).not.toContain('products')
    expect(labels).toContain('analytics_db')
  })

  it('selected node database does not override defaultDatabase for alias column resolution', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)
    setActiveConnectionDatabase('app_db', undefined)
    mockUseSchemaStoreGetState().mockReturnValue({
      connectionStates: {
        [TEST_CONNECTION_ID]: {
          selectedNodeId: 'category:analytics_db:table',
        },
      },
    })

    const entities = [
      makeParsedEntity({
        entityContextType: EntityContextType.TABLE,
        text: 'users',
        aliasText: 'u',
        isContainCaret: true,
      }),
    ]
    const items = await callService({
      text: 'SELECT * FROM users u WHERE u.',
      suggestions: buildSuggestions({ syntax: [], keywords: [] }),
      entities: entities,
      triggerChar: '.',
    })

    const labels = items.map(getLabel)
    expect(labels).toContain('id')
    expect(labels).toContain('email')
    expect(labels).not.toContain('event_id')
    expect(labels).not.toContain('event_type')
  })

  it('selected node database resolves alias columns when defaultDatabase is missing', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)
    setActiveConnectionDatabase(null)
    mockUseSchemaStoreGetState().mockReturnValue({
      connectionStates: {
        [TEST_CONNECTION_ID]: {
          selectedNodeId: 'category:analytics_db:table',
        },
      },
    })

    const entities = [
      makeParsedEntity({
        entityContextType: EntityContextType.TABLE,
        text: 'events',
        aliasText: 'e',
        isContainCaret: true,
      }),
    ]
    const items = await callService({
      text: 'SELECT * FROM events e WHERE e.',
      suggestions: buildSuggestions({ syntax: [], keywords: [] }),
      entities: entities,
      triggerChar: '.',
    })

    const labels = items.map(getLabel)
    expect(labels).toContain('event_id')
    expect(labels).toContain('event_type')
    expect(labels).not.toContain('email')
  })

  it('table. in FROM clause returns nothing during parse fallback', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT * FROM users.',
      suggestions: null,
    })

    expect(items).toEqual([])
  })
})
