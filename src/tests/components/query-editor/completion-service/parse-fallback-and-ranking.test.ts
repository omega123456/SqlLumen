import { resetModelConnections } from '../../../../components/query-editor/completion-service'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { languages } from 'monaco-editor'
import { registerModelConnection } from '../../../../components/query-editor/completion-service'
import { EntityContextType } from 'dt-sql-parser'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  APP_DB_TABLE_LABELS,
  TABLE_REFERENCE_KEYWORD_LABELS,
  USERS_COLUMN_LABELS,
  WHERE_KEYWORD_LABELS,
} from './completion-service.expected'
import {
  getLabel,
  atEndOf,
  buildSuggestions,
  buildEntity,
  callService,
  READY_CACHE,
  READY_CACHE_WITH_SCOPED_OBJECTS,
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

describe('completionService — parse fallback statement-aware routine filtering', () => {
  it('SELECT parse fallback excludes procedures from broad SELECT-list suggestions', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE_WITH_SCOPED_OBJECTS)

    const items = await callService({ text: 'SELECT ', suggestions: null })
    const labels = items.map(getLabel)

    expect(labels).toContain('get_user_count')
    expect(labels).toContain('get_event_total')
    expect(labels).not.toContain('sp_cleanup')
    expect(labels).not.toContain('sp_archive_events')
  })

  it('CALL parse fallback returns database names and scoped procedures only', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE_WITH_SCOPED_OBJECTS)
    mockUseSchemaStoreGetState().mockReturnValue({
      connectionStates: {
        [TEST_CONNECTION_ID]: {
          selectedNodeId: 'database:analytics_db:analytics_db',
        },
      },
    })

    const items = await callService({ text: 'CALL ', suggestions: null })
    const labels = items.map(getLabel)

    expect(labels).toContain('app_db')
    expect(labels).toContain('analytics_db')
    expect(labels).toContain('sp_archive_events')
    expect(labels).not.toContain('sp_cleanup')
    expect(labels).not.toContain('get_event_total')
    expect(labels).not.toContain('users')
    expect(labels).not.toContain('event_rollup_view')
    expect(labels).not.toContain('event_id')
  })

  it('CALL parse fallback prefers the selected database over the active database', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE_WITH_SCOPED_OBJECTS)
    setActiveConnectionDatabase('app_db')
    mockUseSchemaStoreGetState().mockReturnValue({
      connectionStates: {
        [TEST_CONNECTION_ID]: {
          selectedNodeId: 'database:analytics_db:analytics_db',
        },
      },
    })

    const items = await callService({ text: 'CALL ', suggestions: null })
    const labels = items.map(getLabel)

    expect(labels).toContain('sp_archive_events')
    expect(labels).not.toContain('sp_cleanup')
    expect(labels).not.toContain('ABS')
  })

  it('CALL parse fallback ranks databases and procedures above keywords', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({ text: 'CALL ', suggestions: null })
    const schemaLabels = ['app_db', 'analytics_db', 'sp_cleanup']
    const keywordLabels = ['SELECT']

    const schemaItems = items.filter((item) => schemaLabels.includes(getLabel(item)))
    const keywordItems = items.filter((item) => keywordLabels.includes(getLabel(item)))

    expect(schemaItems.map(getLabel)).toEqual(expect.arrayContaining(schemaLabels))
    expect(keywordItems.map(getLabel)).toEqual(expect.arrayContaining(keywordLabels))
    expect(items.map(getLabel)).not.toContain('ABS')

    for (const item of schemaItems) {
      expect(item.sortText).toMatch(/^0_/)
    }

    for (const item of keywordItems) {
      expect(item.sortText).toMatch(/^2_/)
    }
  })

  it('SELECT parse fallback uses the active database as the current scope when no tree node is selected', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE_WITH_SCOPED_OBJECTS)
    setActiveConnectionDatabase('analytics_db')

    const items = await callService({ text: 'SELECT ', suggestions: null })
    const labels = items.map(getLabel)

    expect(labels).toContain('app_db')
    expect(labels).toContain('analytics_db')
    expect(labels).toContain('event_rollup_view')
    expect(labels).toContain('get_event_total')
    expect(labels).toContain('event_id')
    expect(labels).not.toContain('user_activity_view')
    expect(labels).not.toContain('get_user_count')
    expect(labels).not.toContain('email')
    expect(labels).not.toContain('sp_archive_events')
  })

  it('CALL parse fallback uses the active database as the current scope when no tree node is selected', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE_WITH_SCOPED_OBJECTS)
    setActiveConnectionDatabase('analytics_db')

    const items = await callService({ text: 'CALL ', suggestions: null })
    const labels = items.map(getLabel)

    expect(labels).toContain('app_db')
    expect(labels).toContain('analytics_db')
    expect(labels).toContain('sp_archive_events')
    expect(labels).not.toContain('sp_cleanup')
    expect(labels).not.toContain('get_event_total')
    expect(labels).not.toContain('events')
  })
})

// ---------------------------------------------------------------------------
// Context-aware ranking tests
// ---------------------------------------------------------------------------

describe('completionService — context-aware ranking', () => {
  it('column context → columns get sortText "0_" prefix, keywords get "2_" prefix', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT * FROM users WHERE ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
        keywords: ['AND', 'OR', 'LIKE'],
      }),
      entities: [buildEntity(EntityContextType.TABLE, 'users', true)],
    })

    // Column items should have '0_' prefix
    const colItems = items.filter((item) => item.kind === languages.CompletionItemKind.Field)
    expect(colItems.map(getLabel)).toEqual(USERS_COLUMN_LABELS)
    for (const col of colItems) {
      expect(col.sortText).toMatch(/^0_/)
    }

    // Keyword items should have '2_' prefix
    const kwItems = items.filter((item) => item.kind === languages.CompletionItemKind.Keyword)
    expect(kwItems.map(getLabel)).toEqual(WHERE_KEYWORD_LABELS)
    for (const kw of kwItems) {
      expect(kw.sortText).toMatch(/^2_/)
    }
  })

  it('table-reference context ranks schema above keywords', async () => {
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
        keywords: ['FROM', 'WHERE'],
      }),
    })

    // Table items should have '0_' prefix in table-reference context
    const tableItems = items.filter((item) => item.kind === languages.CompletionItemKind.Class)
    expect(tableItems.map(getLabel)).toEqual(APP_DB_TABLE_LABELS)
    for (const table of tableItems) {
      expect(table.sortText).toMatch(/^0_/)
    }

    // Keyword items should rank below schema in table-reference context
    const kwItems = items.filter((item) => item.kind === languages.CompletionItemKind.Keyword)
    expect(kwItems.map(getLabel)).toEqual(TABLE_REFERENCE_KEYWORD_LABELS)
    for (const kw of kwItems) {
      expect(kw.sortText).toMatch(/^2_/)
    }
  })

  it('CALL context ranks databases and procedures above keywords', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'CALL ',
      suggestions: buildSuggestions({
        syntax: [],
        keywords: ['ARCHIVE', 'CONNECT', 'COUNT'],
      }),
    })

    const schemaLabels = ['app_db', 'analytics_db', 'sp_cleanup']
    const keywordLabels = ['ARCHIVE', 'CONNECT', 'COUNT']

    const schemaItems = items.filter((item) => schemaLabels.includes(getLabel(item)))
    const kwItems = items.filter((item) => keywordLabels.includes(getLabel(item)))

    expect(schemaItems.map(getLabel)).toEqual(expect.arrayContaining(schemaLabels))
    expect(kwItems.map(getLabel)).toEqual(expect.arrayContaining(keywordLabels))

    for (const item of schemaItems) {
      expect(item.sortText).toMatch(/^0_/)
    }

    for (const item of kwItems) {
      expect(item.sortText).toMatch(/^2_/)
    }
  })

  it('keywords are still present in column context (not filtered out)', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT * FROM users WHERE ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
        keywords: ['AND', 'OR', 'NOT', 'BETWEEN', 'LIKE'],
      }),
      entities: [buildEntity(EntityContextType.TABLE, 'users', true)],
    })

    const labels = items.map(getLabel)
    // Keywords should be present (not hidden)
    expect(labels).toContain('AND')
    expect(labels).toContain('OR')
    expect(labels).toContain('NOT')
    expect(labels).toContain('BETWEEN')
    expect(labels).toContain('LIKE')

    // Columns should also be present
    expect(labels).toContain('id')
    expect(labels).toContain('email')
    expect(labels).toContain('name')
  })

  it('column context with mixed syntax types ranks columns higher than other schema items', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT  FROM users',
      position: atEndOf('SELECT '),
      suggestions: buildSuggestions({
        syntax: [
          { syntaxContextType: EntityContextType.COLUMN, wordRanges: [] },
          { syntaxContextType: EntityContextType.FUNCTION, wordRanges: [] },
        ],
        keywords: ['SELECT', 'DISTINCT'],
      }),
      entities: [buildEntity(EntityContextType.TABLE, 'users', true)],
    })

    // Column items → '0_'
    const colItems = items.filter((item) => item.kind === languages.CompletionItemKind.Field)
    for (const col of colItems) {
      expect(col.sortText).toMatch(/^0_/)
    }

    // Function items → '1_' (neutral schema)
    const fnItems = items.filter((item) => item.kind === languages.CompletionItemKind.Function)
    for (const fn of fnItems) {
      expect(fn.sortText).toMatch(/^1_/)
    }

    // Keyword items → '2_'
    const kwItems = items.filter((item) => item.kind === languages.CompletionItemKind.Keyword)
    for (const kw of kwItems) {
      expect(kw.sortText).toMatch(/^2_/)
    }
  })

  it('parse-failure fallback (null suggestions) uses neutral "1_" for all items', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT * FRM',
      suggestions: null,
    })

    // All items should have neutral '1_' prefix
    for (const item of items) {
      expect(item.sortText).toMatch(/^1_/)
    }
  })
})
