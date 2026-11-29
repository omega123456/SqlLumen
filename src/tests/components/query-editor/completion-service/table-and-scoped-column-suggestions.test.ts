import { resetModelConnections } from '../../../../components/query-editor/completion-service'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { languages } from 'monaco-editor'
import { registerModelConnection } from '../../../../components/query-editor/completion-service'
import { EntityContextType } from 'dt-sql-parser'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import { DATABASE_LABELS, FROM_KEYWORD_LABELS } from './completion-service.expected'
import {
  getLabel,
  atEndOf,
  buildSuggestions,
  buildEntity,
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

describe('completionService — table suggestions', () => {
  it('returns databases when no database is selected and EntityContextType.TABLE is in syntax', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT * FROM ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.TABLE, wordRanges: [] }],
        keywords: [],
      }),
    })
    const labels = items.map(getLabel)
    expect(labels).toContain('app_db')
    expect(labels).toContain('analytics_db')
    expect(labels).not.toContain('users')
    expect(labels).not.toContain('products')
    expect(labels).not.toContain('events')
  })

  it('ranks databases above keywords after FROM when no database is selected', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT * FROM ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.TABLE, wordRanges: [] }],
        keywords: ['FROM', 'WHERE', 'SELECT'],
      }),
    })

    const dbItems = items.filter(
      (item) =>
        item.kind === languages.CompletionItemKind.Module &&
        ['app_db', 'analytics_db'].includes(getLabel(item))
    )
    const keywordItems = items.filter((item) => item.kind === languages.CompletionItemKind.Keyword)

    expect(dbItems.map(getLabel)).toEqual(DATABASE_LABELS)
    expect(keywordItems.map(getLabel)).toEqual(FROM_KEYWORD_LABELS)

    for (const item of dbItems) {
      expect(item.sortText).toMatch(/^0_/)
    }

    for (const item of keywordItems) {
      expect(item.sortText).toMatch(/^2_/)
    }
  })

  it('returns tables only for the selected database when EntityContextType.TABLE is in syntax', async () => {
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
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.TABLE, wordRanges: [] }],
        keywords: [],
      }),
    })

    const tableItems = items.filter((item) => item.kind === languages.CompletionItemKind.Class)
    const labels = tableItems.map(getLabel)
    expect(labels).toContain('users')
    expect(labels).toContain('products')
    expect(labels).not.toContain('events')
  })

  it('returns database names and selected-database tables before keywords', async () => {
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
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.TABLE, wordRanges: [] }],
        keywords: ['LATERAL', 'SELECT'],
      }),
    })

    const labels = items.map(getLabel)
    expect(labels).toContain('analytics_db')
    expect(labels).toContain('app_db')
    expect(labels).toContain('events')

    const firstSchema = items.find(
      (item) =>
        [languages.CompletionItemKind.Module, languages.CompletionItemKind.Class].includes(
          item.kind
        ) && ['analytics_db', 'app_db', 'events'].includes(getLabel(item))
    )
    const firstKeyword = items.find((item) => item.kind === languages.CompletionItemKind.Keyword)

    expect(firstSchema?.sortText).toMatch(/^0_/)
    expect(firstKeyword?.sortText).toMatch(/^2_/)
  })

  it('ignores defaultDatabase when no tree node is selected', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)
    setActiveConnectionDatabase('app_db')

    const items = await callService({
      text: 'SELECT * FROM ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.TABLE, wordRanges: [] }],
        keywords: [],
      }),
    })

    const labels = items.map(getLabel)
    expect(labels).toContain('app_db')
    expect(labels).toContain('analytics_db')
    expect(labels).not.toContain('users')
    expect(labels).not.toContain('products')
    expect(labels).not.toContain('events')
  })

  it('uses the selected node database even when the selected node is not a database root', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)
    mockUseSchemaStoreGetState().mockReturnValue({
      connectionStates: {
        [TEST_CONNECTION_ID]: {
          selectedNodeId: 'table:analytics_db:events',
        },
      },
    })

    const items = await callService({
      text: 'SELECT * FROM ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.TABLE, wordRanges: [] }],
        keywords: [],
      }),
    })

    const labels = items.map(getLabel)
    expect(labels).toContain('analytics_db')
    expect(labels).toContain('app_db')
    expect(labels).toContain('events')
  })
})

describe('completionService — column suggestions scoped', () => {
  it('scopes columns to tables in the caret statement when entities are available', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const entities = [buildEntity(EntityContextType.TABLE, 'users', true)]
    const items = await callService({
      text: 'SELECT  FROM users',
      position: atEndOf('SELECT '),
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
        keywords: [],
      }),
      entities: entities,
    })
    const colItems = items.filter((item) => item.kind === languages.CompletionItemKind.Field)
    const labels = colItems.map(getLabel)
    // Should include columns from 'users' table only
    expect(labels).toContain('id')
    expect(labels).toContain('email')
    expect(labels).toContain('name')
    // Should NOT include columns from 'products' or 'events'
    expect(labels).not.toContain('title')
    expect(labels).not.toContain('event_id')
  })

  it('scopes columns for qualified table entity (analytics_db.events)', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    // Entity text is "analytics_db.events" — a qualified table reference
    const entities = [buildEntity(EntityContextType.TABLE, 'analytics_db.events', true)]
    const items = await callService({
      text: 'SELECT  FROM analytics_db.events WHERE id =',
      position: atEndOf('SELECT '),
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
        keywords: [],
      }),
      entities: entities,
    })
    const colItems = items.filter((item) => item.kind === languages.CompletionItemKind.Field)
    const labels = colItems.map(getLabel)
    // Should include columns from analytics_db.events
    expect(labels).toContain('event_id')
    expect(labels).toContain('event_type')
    // Should NOT include columns from app_db tables
    expect(labels).not.toContain('id')
    expect(labels).not.toContain('email')
    expect(labels).not.toContain('title')
  })
})
