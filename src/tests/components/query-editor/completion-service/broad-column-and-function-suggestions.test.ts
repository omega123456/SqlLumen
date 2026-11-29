import { resetModelConnections } from '../../../../components/query-editor/completion-service'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { languages } from 'monaco-editor'
import { registerModelConnection } from '../../../../components/query-editor/completion-service'
import { EntityContextType } from 'dt-sql-parser'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  getLabel,
  atEndOf,
  buildSuggestions,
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

describe('completionService — column suggestions broad fallback', () => {
  it('returns all columns when no entities with isContainCaret exist', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
        keywords: [],
      }),
      entities: [],
    })
    const colItems = items.filter((item) => item.kind === languages.CompletionItemKind.Field)
    const labels = colItems.map(getLabel)
    // Should include columns from all tables
    expect(labels).toContain('id')
    expect(labels).toContain('email')
    expect(labels).toContain('title')
    expect(labels).toContain('event_id')
  })

  it('after SELECT * space, keeps FROM keyword suggestions instead of broad column suggestions', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT * ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [{ text: '*' }] }],
        keywords: ['FROM'],
      }),
      entities: null,
    })

    const labels = items.map(getLabel)
    const colItems = items.filter((item) => item.kind === languages.CompletionItemKind.Field)

    expect(labels).toContain('FROM')
    expect(colItems).toEqual([])
  })

  it('after SELECT table.* space, keeps FROM keyword suggestions instead of broad column suggestions', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT users.* ',
      suggestions: buildSuggestions({
        syntax: [],
        keywords: ['FROM'],
      }),
      entities: null,
    })

    const labels = items.map(getLabel)
    const colItems = items.filter((item) => item.kind === languages.CompletionItemKind.Field)

    expect(labels).toContain('FROM')
    expect(colItems).toEqual([])
  })

  it('after SELECT db.table.* space, keeps FROM keyword suggestions instead of broad column suggestions', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT app_db.users.* ',
      suggestions: buildSuggestions({
        syntax: [],
        keywords: ['FROM'],
      }),
      entities: null,
    })

    const labels = items.map(getLabel)
    const colItems = items.filter((item) => item.kind === languages.CompletionItemKind.Field)

    expect(labels).toContain('FROM')
    expect(colItems).toEqual([])
  })

  it('scopes broad SELECT-list column suggestions to the active database', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)
    setActiveConnectionDatabase('app_db')

    const items = await callService({
      text: 'SELECT ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
        keywords: [],
      }),
      entities: null,
    })

    const colItems = items.filter((item) => item.kind === languages.CompletionItemKind.Field)
    const labels = colItems.map(getLabel)

    expect(labels).toContain('id')
    expect(labels).toContain('email')
    expect(labels).toContain('name')
    expect(labels).toContain('title')
    expect(labels).not.toContain('event_id')
    expect(labels).not.toContain('event_type')
  })

  it('supplements broad SELECT-list suggestions with databases, functions, and views from all databases when no scope is selected', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE_WITH_SCOPED_OBJECTS)

    const items = await callService({
      text: 'SELECT ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
        keywords: [],
      }),
      entities: null,
    })

    const labels = items.map(getLabel)

    expect(labels).toContain('id')
    expect(labels).toContain('email')
    expect(labels).toContain('app_db')
    expect(labels).toContain('analytics_db')
    expect(labels).toContain('user_activity_view')
    expect(labels).toContain('event_rollup_view')
    expect(labels).toContain('get_user_count')
    expect(labels).toContain('get_event_total')
    expect(labels).not.toContain('sp_cleanup')
    expect(labels).not.toContain('sp_archive_events')
  })

  it('scopes broad SELECT-list functions and views to the selected database while still listing databases', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE_WITH_SCOPED_OBJECTS)
    mockUseSchemaStoreGetState().mockReturnValue({
      connectionStates: {
        [TEST_CONNECTION_ID]: {
          selectedNodeId: 'database:analytics_db:analytics_db',
        },
      },
    })

    const items = await callService({
      text: 'SELECT ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
        keywords: [],
      }),
      entities: null,
    })

    const labels = items.map(getLabel)

    expect(labels).toContain('app_db')
    expect(labels).toContain('analytics_db')
    expect(labels).toContain('event_rollup_view')
    expect(labels).toContain('get_event_total')
    expect(labels).not.toContain('user_activity_view')
    expect(labels).not.toContain('get_user_count')
    expect(labels).not.toContain('sp_cleanup')
    expect(labels).not.toContain('sp_archive_events')
  })

  it('prefers the selected database over the active database for broad SELECT-list suggestions', async () => {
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

    const items = await callService({
      text: 'SELECT ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
        keywords: [],
      }),
    })
    const labels = items.map(getLabel)

    expect(labels).toContain('event_id')
    expect(labels).toContain('event_rollup_view')
    expect(labels).toContain('get_event_total')
    expect(labels).not.toContain('email')
    expect(labels).not.toContain('user_activity_view')
    expect(labels).not.toContain('get_user_count')
  })

  it('falls back to the selected schema database when no active database is set', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)
    setActiveConnectionDatabase(null)
    mockUseSchemaStoreGetState().mockReturnValue({
      connectionStates: {
        [TEST_CONNECTION_ID]: {
          selectedNodeId: 'database:analytics_db:analytics_db',
        },
      },
    })

    const items = await callService({
      text: 'SELECT ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
        keywords: [],
      }),
      entities: null,
    })

    const colItems = items.filter((item) => item.kind === languages.CompletionItemKind.Field)
    const labels = colItems.map(getLabel)

    expect(labels).toContain('event_id')
    expect(labels).toContain('event_type')
    expect(labels).not.toContain('email')
    expect(labels).not.toContain('title')
  })

  it('scopes SELECT-list Ctrl+Space suggestions to tables referenced later in the same statement', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)
    setActiveConnectionDatabase('app_db')

    const items = await callService({
      text: 'SELECT  FROM users u',
      position: atEndOf('SELECT '),
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
        keywords: [],
      }),
      entities: null,
    })

    const colItems = items.filter((item) => item.kind === languages.CompletionItemKind.Field)
    const labels = colItems.map(getLabel)

    expect(labels).toContain('id')
    expect(labels).toContain('email')
    expect(labels).toContain('name')
    expect(labels).not.toContain('title')
    expect(labels).not.toContain('event_id')
  })
})

describe('completionService — function suggestions', () => {
  it('returns functions when EntityContextType.FUNCTION is in syntax', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.FUNCTION, wordRanges: [] }],
        keywords: [],
      }),
    })
    const fnItems = items.filter((item) => item.kind === languages.CompletionItemKind.Function)
    expect(fnItems.map(getLabel)).toContain('get_user_count')
    // PROCEDURE should NOT be included in FUNCTION context
    expect(fnItems.map(getLabel)).not.toContain('sp_cleanup')
  })

  it('includes built-in functions alongside stored functions in FUNCTION context', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.FUNCTION, wordRanges: [] }],
        keywords: [],
      }),
    })

    const fnLabels = items
      .filter((item) => item.kind === languages.CompletionItemKind.Function)
      .map(getLabel)

    expect(fnLabels).toContain('get_user_count')
    expect(fnLabels).toContain('SLEEP')
    expect(fnLabels).toContain('NOW')
    expect(fnLabels).not.toContain('sp_cleanup')
  })

  it('does not surface operator keywords as function completions in FUNCTION context', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.FUNCTION, wordRanges: [] }],
        keywords: [],
      }),
    })

    const fnLabels = items
      .filter((item) => item.kind === languages.CompletionItemKind.Function)
      .map(getLabel)

    expect(fnLabels).not.toContain('BETWEEN')
    expect(fnLabels).not.toContain('LIKE')
    expect(fnLabels).not.toContain('CASE')
  })
})
