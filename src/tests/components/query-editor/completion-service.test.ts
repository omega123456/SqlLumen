import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { languages } from 'monaco-editor'

import * as SchemaMetadataCacheModule from '../../../components/query-editor/schema-metadata-cache'
import * as SchemaStoreModule from '../../../stores/schema-store'
import * as ConnectionStoreModule from '../../../stores/connection-store'
import { resetConnectionStore } from '../../helpers/connection-test-utils'
import {
  makeFakeMonacoModel,
  makeParsedEntity,
  spiedFn,
  spyOnEmptySchemaCache,
} from '../../helpers/monaco-fakes'

import {
  completionService,
  registerModelConnection,
  unregisterModelConnection,
  resetModelConnections,
  onModelConnectionChange,
} from '../../../components/query-editor/completion-service'
import { EntityContextType } from 'dt-sql-parser'
import type { CompletionService, ICompletionItem } from 'monaco-sql-languages'
import type { NodeType } from '../../../types/schema'
import { resetSettingsStore } from '../../helpers/settings-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { SQL_KEYWORDS } from '../../../components/query-editor/sql-keywords'
import {
  ALL_CACHED_COLUMN_LABELS,
  APP_DB_TABLE_LABELS,
  DATABASE_LABELS,
  FROM_KEYWORD_LABELS,
  TABLE_REFERENCE_KEYWORD_LABELS,
  USERS_COLUMN_LABELS,
  WHERE_KEYWORD_LABELS,
} from './completion-service.expected'

// ---------------------------------------------------------------------------
// Helpers for working with completion items
// ---------------------------------------------------------------------------

type CompletionServiceArguments = Parameters<CompletionService>
type CompletionResult = Awaited<ReturnType<CompletionService>>

function getLabel(item: ICompletionItem): string {
  if (typeof item.label === 'string') return item.label
  return item.label.label
}

function unwrapResult(result: CompletionResult): ICompletionItem[] {
  return Array.isArray(result) ? result : result.suggestions
}

// ---------------------------------------------------------------------------
// Mock model / position / context builders
// ---------------------------------------------------------------------------

function createMockModel(text: string, uri = 'inmemory://model/1') {
  return makeFakeMonacoModel(text, { uri: uri })
}

function pos(lineNumber: number, column: number) {
  return { lineNumber, column }
}

function atEndOfLine(text: string, lineText: string) {
  const lineIndex = text.split('\n').indexOf(lineText)
  return pos(lineIndex + 1, lineText.length + 1)
}

function atEndOf(text: string) {
  const lines = text.split('\n')
  const lastLine = lines[lines.length - 1]
  return pos(lines.length, lastLine.length + 1)
}

function ctx(triggerCharacter?: string) {
  return {
    triggerKind: triggerCharacter ? 1 : 0,
    triggerCharacter: triggerCharacter,
  }
}

function buildSuggestions(
  overrides?: Partial<{
    syntax: Array<{ syntaxContextType: string; wordRanges: unknown[] }>
    keywords: string[]
  }>
) {
  return {
    syntax: [],
    keywords: [],
    ...overrides,
  }
}

function buildEntity(type: EntityContextType, text: string, isContainCaret = false) {
  return makeParsedEntity({
    entityContextType: type,
    text: text,
    isContainCaret: isContainCaret,
  })
}

interface CallServiceOptions {
  text: string
  position?: { lineNumber: number; column: number }
  suggestions: unknown
  entities?: unknown
  triggerChar?: string
  snippets?: CompletionServiceArguments[5]
  uri?: string
}

async function callService(options: CallServiceOptions): Promise<ICompletionItem[]> {
  const model = createMockModel(options.text, options.uri ?? 'inmemory://model/1')
  const result = await completionService(
    model,
    (options.position ?? atEndOf(options.text)) as CompletionServiceArguments[1],
    ctx(options.triggerChar) as CompletionServiceArguments[2],
    options.suggestions as CompletionServiceArguments[3],
    (options.entities ?? null) as CompletionServiceArguments[4],
    options.snippets
  )
  return unwrapResult(result)
}

// ---------------------------------------------------------------------------
// Cache fixtures
// ---------------------------------------------------------------------------

const READY_CACHE = {
  status: 'ready' as const,
  databases: ['app_db', 'analytics_db'],
  tables: {
    app_db: [
      { name: 'users', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 1000, dataSize: 1048576 },
      { name: 'products', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 500, dataSize: 524288 },
    ],
    analytics_db: [
      {
        name: 'events',
        engine: 'InnoDB',
        charset: 'utf8mb4',
        rowCount: 50000,
        dataSize: 10485760,
      },
    ],
  },
  columns: {
    'app_db.users': [
      { name: 'id', dataType: 'int' },
      { name: 'email', dataType: 'varchar(255)' },
      { name: 'name', dataType: 'varchar(100)' },
    ],
    'app_db.products': [
      { name: 'id', dataType: 'int' },
      { name: 'title', dataType: 'varchar(200)' },
    ],
    'analytics_db.events': [
      { name: 'event_id', dataType: 'int' },
      { name: 'event_type', dataType: 'varchar(50)' },
    ],
  },
  routines: {
    app_db: [
      { name: 'get_user_count', routineType: 'FUNCTION' },
      { name: 'sp_cleanup', routineType: 'PROCEDURE' },
    ],
  },
  foreignKeys: {},
  indexes: {},
}

const READY_CACHE_WITH_SCOPED_OBJECTS = {
  status: 'ready' as const,
  databases: ['app_db', 'analytics_db'],
  tables: {
    app_db: [
      { name: 'users', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 1000, dataSize: 1048576 },
      { name: 'products', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 500, dataSize: 524288 },
      {
        name: 'user_activity_view',
        engine: '',
        charset: 'utf8mb4',
        rowCount: 0,
        dataSize: 0,
      },
    ],
    analytics_db: [
      {
        name: 'events',
        engine: 'InnoDB',
        charset: 'utf8mb4',
        rowCount: 50000,
        dataSize: 10485760,
      },
      {
        name: 'event_rollup_view',
        engine: '',
        charset: 'utf8mb4',
        rowCount: 0,
        dataSize: 0,
      },
    ],
  },
  columns: {
    'app_db.users': [
      { name: 'id', dataType: 'int' },
      { name: 'email', dataType: 'varchar(255)' },
      { name: 'name', dataType: 'varchar(100)' },
    ],
    'app_db.products': [
      { name: 'id', dataType: 'int' },
      { name: 'title', dataType: 'varchar(200)' },
    ],
    'app_db.user_activity_view': [
      { name: 'user_id', dataType: 'int' },
      { name: 'last_seen_at', dataType: 'datetime' },
    ],
    'analytics_db.events': [
      { name: 'event_id', dataType: 'int' },
      { name: 'event_type', dataType: 'varchar(50)' },
    ],
    'analytics_db.event_rollup_view': [
      { name: 'event_total', dataType: 'bigint' },
      { name: 'event_day', dataType: 'date' },
    ],
  },
  routines: {
    app_db: [
      { name: 'get_user_count', routineType: 'FUNCTION' },
      { name: 'sp_cleanup', routineType: 'PROCEDURE' },
    ],
    analytics_db: [
      { name: 'get_event_total', routineType: 'FUNCTION' },
      { name: 'sp_archive_events', routineType: 'PROCEDURE' },
    ],
  },
  foreignKeys: {},
  indexes: {},
}

const READY_CACHE_WITH_EMPTY_DB = {
  ...READY_CACHE_WITH_SCOPED_OBJECTS,
  databases: [...READY_CACHE_WITH_SCOPED_OBJECTS.databases, 'empty_db'],
  tables: {
    ...READY_CACHE_WITH_SCOPED_OBJECTS.tables,
    empty_db: [],
  },
  routines: {
    ...READY_CACHE_WITH_SCOPED_OBJECTS.routines,
    empty_db: [],
  },
}

const EMPTY_CACHE = {
  status: 'empty' as const,
  databases: [],
  tables: {},
  columns: {},
  routines: {},
  foreignKeys: {},
  indexes: {},
}

// ---------------------------------------------------------------------------
// Accessor helpers for spied functions
// ---------------------------------------------------------------------------

function mockGetCache() {
  return spiedFn(SchemaMetadataCacheModule, 'getCache')
}

function mockGetPendingLoad() {
  return spiedFn(SchemaMetadataCacheModule, 'getPendingLoad')
}

function mockLoadCache() {
  return spiedFn(SchemaMetadataCacheModule, 'loadCache')
}

function mockUseSchemaStoreGetState() {
  return spiedFn(SchemaStoreModule.useSchemaStore, 'getState')
}

function mockParseNodeId() {
  return spiedFn(SchemaStoreModule, 'parseNodeId')
}

beforeEach(() => {
  spyOnEmptySchemaCache()

  vi.spyOn(SchemaStoreModule.useSchemaStore, 'getState').mockReturnValue({
    connectionStates: {},
  } as never)
  vi.spyOn(SchemaStoreModule, 'parseNodeId').mockImplementation((nodeId: string) => {
    const [type, database, name] = nodeId.split(':')
    return {
      type: type as NodeType,
      database: database ?? '',
      name: name ?? '',
    }
  })

  resetConnectionStore()
})

afterEach(() => {
  resetModelConnections()
})

describe('Model-URI registry', () => {
  it('notifies listeners when a model connection registers or unregisters', () => {
    const listener = vi.fn()
    const unsubscribe = onModelConnectionChange(listener)

    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    unregisterModelConnection('inmemory://model/1')
    unsubscribe()
    registerModelConnection({ uri: 'inmemory://model/2', connectionId: TEST_CONNECTION_ID })

    expect(listener.mock.calls).toEqual([['inmemory://model/1'], ['inmemory://model/1']])
  })

  it('registers and looks up a model-connection mapping', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SEL',
      suggestions: buildSuggestions({ keywords: ['SELECT'] }),
    })
    expect(items.map(getLabel)).toContain('SELECT')
  })

  it('unregisters a mapping so subsequent lookups return undefined', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    unregisterModelConnection('inmemory://model/1')
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SEL',
      suggestions: buildSuggestions({ keywords: ['SELECT', 'SET'] }),
    })
    const labels = items.map(getLabel)
    expect(labels).toContain('SELECT')
    expect(labels).toContain('SET')
    // No schema items since no connectionId
    const tableItems = items.filter((item) => item.kind === languages.CompletionItemKind.Class)
    expect(tableItems).toEqual([])
  })

  it('resetModelConnections clears all entries', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    registerModelConnection({ uri: 'inmemory://model/2', connectionId: 'conn-2' })
    resetModelConnections()

    mockGetCache().mockReturnValue(READY_CACHE)
    const items = await callService({
      text: 'SE',
      suggestions: buildSuggestions({ keywords: ['SELECT'] }),
    })
    // No schema items since no connectionId after reset
    const moduleItems = items.filter((item) => item.kind === languages.CompletionItemKind.Module)
    expect(moduleItems).toEqual([])
  })
})

describe('completionService — no connectionId', () => {
  it('returns only keyword suggestions when no model-connection mapping exists', async () => {
    const items = await callService({
      text: 'SEL',
      suggestions: buildSuggestions({ keywords: ['SELECT', 'SET'] }),
    })
    expect(items.every((item) => item.kind === languages.CompletionItemKind.Keyword)).toBe(true)
    expect(items.map(getLabel)).toEqual(['SELECT', 'SET'])
  })
})

describe('completionService — parse-failure fallback', () => {
  it('returns schema dump + basic keywords when suggestions is null', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT * FRM',
      suggestions: null,
    })
    const labels = items.map(getLabel)

    // Basic SQL keywords
    expect(labels).toContain('SELECT')
    expect(labels).toContain('FROM')
    expect(labels).toContain('WHERE')

    // Databases
    expect(labels).toContain('app_db')
    expect(labels).toContain('analytics_db')

    // Tables
    expect(labels).toContain('users')
    expect(labels).toContain('products')
    expect(labels).toContain('events')

    // Columns
    expect(labels).toContain('id')
    expect(labels).toContain('email')

    // Routines
    expect(labels).toContain('get_user_count')
    // PROCEDURE should NOT be included in SELECT parse-fallback
    expect(labels).not.toContain('sp_cleanup')
  })

  it('returns only basic keywords when suggestions is null and no connectionId', async () => {
    const items = await callService({ text: 'broken sql', suggestions: null })
    const labels = items.map(getLabel)

    expect(labels).toContain('SELECT')
    expect(labels).toContain('FROM')
    // No schema items
    const classItems = items.filter((item) => item.kind === languages.CompletionItemKind.Class)
    expect(classItems).toEqual([])
  })

  // dt-sql-parser degrades to a non-null but fully-empty suggestions object
  // when it chokes earlier in the statement — e.g. an unquoted non-reserved
  // keyword used as an identifier (`smp.active`) starves every caret after it
  // of context. Treat that the same as a parse failure so completions recover.
  it('falls back to schema dump + keywords when suggestions has empty syntax AND keywords', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const sql = 'SELECT smp.active, '
    const items = await callService({
      text: sql,
      suggestions: buildSuggestions(),
    })
    const labels = items.map(getLabel)

    // Basic SQL keywords come back instead of nothing
    expect(labels).toContain('SELECT')
    expect(labels).toContain('FROM')
    // Schema items are restored too (select-list scope dumps columns/tables)
    expect(labels).toContain('users')
    expect(labels).toContain('email')
  })
})

describe('completionService — loading cache', () => {
  it('returns parser keywords immediately when cache status is loading', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue({ ...EMPTY_CACHE, status: 'loading' })

    const items = await callService({
      text: '',
      suggestions: buildSuggestions({ keywords: ['SELECT', 'UPDATE'] }),
    })
    const labels = items.map(getLabel)

    expect(labels).toContain('SELECT')
    expect(labels).toContain('UPDATE')
    expect(labels).not.toContain('Loading schema...')
  })
})

describe('completionService — error cache', () => {
  it('returns error placeholder when cache status is error', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue({
      ...EMPTY_CACHE,
      status: 'error',
      error: 'Connection failed',
    })

    const items = await callService({
      text: '',
      suggestions: buildSuggestions({ keywords: ['SELECT'] }),
    })
    expect(items.map(getLabel)).toEqual(['Schema unavailable'])
    expect(items[0].kind).toBe(languages.CompletionItemKind.Text)
  })
})

describe('completionService — keyword suggestions', () => {
  it('maps suggestions.keywords to CompletionItem with kind Keyword', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SE',
      suggestions: buildSuggestions({ keywords: ['SELECT', 'SET', 'SHOW'] }),
    })
    const kwItems = items.filter((item) => item.kind === languages.CompletionItemKind.Keyword)
    const labels = kwItems.map(getLabel)
    expect(labels).toContain('SELECT')
    expect(labels).toContain('SET')
    expect(labels).toContain('SHOW')
  })
})

describe('completionService — database suggestions', () => {
  it('returns databases when EntityContextType.DATABASE is in suggestions.syntax', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'USE ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.DATABASE, wordRanges: [] }],
        keywords: [],
      }),
    })
    const dbItems = items.filter((item) => item.kind === languages.CompletionItemKind.Module)
    expect(dbItems.map(getLabel)).toContain('app_db')
    expect(dbItems.map(getLabel)).toContain('analytics_db')
  })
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
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: 'app_db' },
          sessionDatabase: 'app_db',
          status: 'connected',
        },
      },
    } as never)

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
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: 'app_db' },
          sessionDatabase: 'app_db',
          status: 'connected',
        },
      },
    } as never)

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
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: 'app_db' },
          sessionDatabase: 'app_db',
          status: 'connected',
        },
      },
    } as never)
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
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: null },
          sessionDatabase: null,
          status: 'connected',
        },
      },
    } as never)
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
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: 'app_db' },
          sessionDatabase: 'app_db',
          status: 'connected',
        },
      },
    } as never)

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

describe('completionService — procedure suggestions', () => {
  it('returns procedures when EntityContextType.PROCEDURE is in syntax', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'CALL ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.PROCEDURE, wordRanges: [] }],
        keywords: [],
      }),
    })
    // Procedures use Module kind per the implementation
    const procItems = items.filter(
      (item) => item.kind === languages.CompletionItemKind.Module && getLabel(item) === 'sp_cleanup'
    )
    expect(procItems.map(getLabel)).toEqual(['sp_cleanup'])
    // FUNCTION should NOT be included
    const fnItems = items.filter(
      (item) =>
        item.kind === languages.CompletionItemKind.Function && getLabel(item) === 'get_user_count'
    )
    expect(fnItems).toEqual([])
  })

  it('supplements CALL suggestions with database names and procedures in the current scope', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE_WITH_SCOPED_OBJECTS)

    const items = await callService({
      text: 'CALL ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.PROCEDURE, wordRanges: [] }],
        keywords: [],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).toContain('app_db')
    expect(labels).toContain('analytics_db')
    expect(labels).toContain('sp_cleanup')
    expect(labels).toContain('sp_archive_events')
    expect(labels).not.toContain('get_user_count')
    expect(labels).not.toContain('get_event_total')
  })

  it('scopes CALL suggestions to the selected database while still listing databases', async () => {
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
      text: 'CALL ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.PROCEDURE, wordRanges: [] }],
        keywords: [],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).toContain('app_db')
    expect(labels).toContain('analytics_db')
    expect(labels).toContain('sp_archive_events')
    expect(labels).not.toContain('sp_cleanup')
    expect(labels).not.toContain('get_user_count')
    expect(labels).not.toContain('get_event_total')
  })

  it('prefers the selected database over the active database for CALL suggestions', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE_WITH_SCOPED_OBJECTS)
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: 'app_db' },
          sessionDatabase: 'app_db',
          status: 'connected',
        },
      },
    } as never)
    mockUseSchemaStoreGetState().mockReturnValue({
      connectionStates: {
        [TEST_CONNECTION_ID]: {
          selectedNodeId: 'database:analytics_db:analytics_db',
        },
      },
    })

    const items = await callService({
      text: 'CALL ',
      suggestions: buildSuggestions({
        syntax: [],
        keywords: [],
      }),
    })
    const labels = items.map(getLabel)

    expect(labels).toContain('sp_archive_events')
    expect(labels).not.toContain('sp_cleanup')
    expect(labels).not.toContain('get_event_total')
  })

  it('supplements CALL suggestions even when the parser provides no procedure syntax context', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE_WITH_SCOPED_OBJECTS)

    const items = await callService({
      text: 'CALL ',
      suggestions: buildSuggestions({
        syntax: [],
        keywords: [],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).toContain('app_db')
    expect(labels).toContain('analytics_db')
    expect(labels).toContain('sp_cleanup')
    expect(labels).not.toContain('get_user_count')
  })

  it('supplements stored routine body keywords that the parser omits inside BEGIN END blocks', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'CREATE PROCEDURE test()\nBEGIN\n  DECL\nEND',
      position: atEndOf('CREATE PROCEDURE test()\nBEGIN\n  DECL'),
      suggestions: buildSuggestions({
        keywords: ['SELECT', 'SET'],
      }),
    })

    const labels = items.map(getLabel)

    const expectedRoutineKeywords = [
      'CONDITION',
      'CONTINUE',
      'DECLARE',
      'ELSEIF',
      'EXIT',
      'ITERATE',
      'LEAVE',
      'LOOP',
      'RESIGNAL',
      'SIGNAL',
      'WHILE',
    ]
    const expectedParserKeywords = ['SELECT', 'SET']

    expect(labels).toEqual(expect.arrayContaining(expectedRoutineKeywords))
    expect(labels).toEqual(expect.arrayContaining(expectedParserKeywords))
  })

  it('does not treat BEGIN inside routine comments as routine-body context', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'CREATE PROCEDURE test()\n-- BEGIN later\nSELECT ',
      suggestions: buildSuggestions({
        keywords: ['SELECT', 'SET'],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).not.toContain('DECLARE')
    expect(labels).not.toContain('LOOP')
    expect(labels).toEqual(expect.arrayContaining(['SELECT', 'SET']))
  })

  it('does not inject routine-body keywords inside nested SQL clause contexts', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'CREATE PROCEDURE test()\nBEGIN\n  SELECT * FROM users WHERE \nEND',
      position: atEndOf('CREATE PROCEDURE test()\nBEGIN\n  SELECT * FROM users WHERE '),
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
        keywords: ['WHERE'],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).not.toContain('DECLARE')
    expect(labels).not.toContain('LOOP')
    expect(labels).toContain('WHERE')
  })

  it('still detects routine-body context when a comment contains quotes before BEGIN', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: "CREATE PROCEDURE test()\n-- comment with ' quote\nBEGIN\n  SET @value = 'x'\n  DECL\nEND",
      position: atEndOf(
        "CREATE PROCEDURE test()\n-- comment with ' quote\nBEGIN\n  SET @value = 'x'\n  DECL"
      ),
      suggestions: buildSuggestions({
        keywords: ['SELECT', 'SET'],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).toContain('DECLARE')
    expect(labels).toContain('LOOP')
  })

  it('does not inject routine-body keywords after END closes the routine body', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'CREATE PROCEDURE test()\nBEGIN\n  SELECT 1;\nEND\nSEL',
      suggestions: buildSuggestions({
        keywords: ['SELECT', 'SET'],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).not.toContain('DECLARE')
    expect(labels).not.toContain('LOOP')
    expect(labels).toEqual(expect.arrayContaining(['SELECT', 'SET']))
  })

  it('still supplements DECLARE in procedure bodies after prior semicolon statements', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'CREATE PROCEDURE test()\nBEGIN\n  SET @value = 1;\n  DECL\nEND',
      position: atEndOf('CREATE PROCEDURE test()\nBEGIN\n  SET @value = 1;\n  DECL'),
      suggestions: buildSuggestions({
        keywords: ['SELECT', 'SET'],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).toContain('DECLARE')
    expect(labels).toContain('LOOP')
    expect(labels).toEqual(expect.arrayContaining(['SELECT', 'SET']))
  })

  it('keeps supplementing DECLARE after END IF inside a procedure body', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const text = [
      'CREATE PROCEDURE test()',
      'BEGIN',
      '  IF 1 = 1 THEN',
      '    SET @value = 1;',
      '  END IF;',
      '  DECL',
      'END',
    ].join('\n')
    const items = await callService({
      text: text,
      position: atEndOfLine(text, '  DECL'),
      suggestions: buildSuggestions({
        keywords: ['SELECT', 'SET'],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).toContain('DECLARE')
    expect(labels).toContain('LOOP')
  })

  it('supplements DECLARE when DELIMITER and USE appear before CREATE PROCEDURE', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const text = [
      'USE app_db;',
      'DELIMITER $$',
      'CREATE PROCEDURE test()',
      'BEGIN',
      '  SET @value = 1;',
      '  DECL',
      'END$$',
      'DELIMITER ;',
    ].join('\n')
    const items = await callService({
      text: text,
      position: atEndOfLine(text, '  DECL'),
      suggestions: buildSuggestions({
        keywords: ['SELECT', 'SET'],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).toContain('DECLARE')
    expect(labels).toContain('LOOP')
  })

  it('supplements DECLARE in routine body even when parser syntax contexts are non-empty', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'CREATE PROCEDURE test()\nBEGIN\n  DECL\nEND',
      position: atEndOf('CREATE PROCEDURE test()\nBEGIN\n  DECL'),
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
        keywords: ['SELECT', 'SET'],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).toContain('DECLARE')
    expect(labels).toContain('SELECT')
    expect(labels).toContain('SET')
  })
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
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: 'app_db' },
          sessionDatabase: 'app_db',
          status: 'connected',
        },
      },
    } as never)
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
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: 'analytics_db' },
          sessionDatabase: 'analytics_db',
          status: 'connected',
        },
      },
    } as never)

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
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: 'analytics_db' },
          sessionDatabase: 'analytics_db',
          status: 'connected',
        },
      },
    } as never)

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

describe('completionService — snippet handling', () => {
  it('maps snippets to CompletionItem with InsertAsSnippet insertTextRules', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const snippets = [
      {
        prefix: 'sel',
        label: 'SELECT statement',
        body: 'SELECT ${1:columns} FROM ${2:table}',
        insertText: 'SELECT ${1:columns} FROM ${2:table}',
        description: 'Basic SELECT',
      },
    ]
    const items = await callService({
      text: 'SE',
      suggestions: buildSuggestions({ keywords: ['SELECT'] }),
      entities: null,
      snippets: snippets,
    })
    const snippetItems = items.filter((item) => item.kind === languages.CompletionItemKind.Snippet)
    expect(snippetItems.map(getLabel)).toEqual(['SELECT statement'])
    expect(snippetItems[0].insertText).toBe('SELECT ${1:columns} FROM ${2:table}')
    expect(snippetItems[0].insertTextRules).toBe(
      languages.CompletionItemInsertTextRule.InsertAsSnippet
    )
  })

  it('converts snippet body array to single string', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const snippets = [
      {
        prefix: 'ins',
        label: 'INSERT snippet',
        body: ['INSERT INTO ${1:table}', '(${2:columns})', 'VALUES (${3:values})'],
        description: 'INSERT template',
      },
    ]
    const items = await callService({
      text: 'SE',
      suggestions: buildSuggestions({ keywords: [] }),
      entities: null,
      snippets: snippets,
    })
    const snippetItems = items.filter((item) => item.kind === languages.CompletionItemKind.Snippet)
    expect(snippetItems.map(getLabel)).toEqual(['INSERT snippet'])
    expect(snippetItems[0].insertText).toBe(
      'INSERT INTO ${1:table}\n(${2:columns})\nVALUES (${3:values})'
    )
  })

  it('filters out built-in snippet completions with lowercase/hyphenated labels', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const snippets = [
      {
        prefix: 'select',
        label: 'select-join',
        body: 'select * from ${1:table1} join ${2:table2}',
        description: 'bad built-in snippet',
      },
      {
        prefix: 'sel',
        label: 'SELECT statement',
        body: 'SELECT ${1:columns} FROM ${2:table}',
        description: 'good snippet',
      },
    ]

    const items = await callService({
      text: 'selec',
      suggestions: buildSuggestions({ keywords: ['SELECT'] }),
      entities: null,
      snippets: snippets,
    })

    const labels = items.map(getLabel)
    expect(labels).toContain('SELECT')
    expect(labels).toContain('SELECT statement')
    expect(labels).not.toContain('select-join')
  })
})

describe('completionService — empty/ready cache with no syntax matches', () => {
  it('returns keywords from suggestions even when cache is empty', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(EMPTY_CACHE)

    const items = await callService({
      text: 'SE',
      suggestions: buildSuggestions({ keywords: ['SELECT', 'SET'] }),
    })
    const labels = items.map(getLabel)
    expect(labels).toContain('SELECT')
    expect(labels).toContain('SET')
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

describe('completionService — no range set on items', () => {
  it('does not set range on completion items (library handles it)', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'SELECT ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.TABLE, wordRanges: [] }],
        keywords: ['SELECT'],
      }),
    })
    for (const item of items) {
      expect(item.range).toBeUndefined()
    }
  })
})

// ---------------------------------------------------------------------------
// Alias resolution integration tests
// ---------------------------------------------------------------------------

describe('completionService — alias resolution via dot notation', () => {
  it('returns columns for an aliased table (unqualified alias with activeDatabase)', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: 'app_db' },
          sessionDatabase: 'app_db',
          status: 'connected',
        },
      },
    } as never)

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
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: 'app_db' },
          sessionDatabase: 'app_db',
          status: 'connected',
        },
      },
    } as never)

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
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: 'app_db' },
          sessionDatabase: 'app_db',
          status: 'connected',
        },
      },
    } as never)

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
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: 'nonexistent_db' },
          sessionDatabase: 'nonexistent_db',
          status: 'connected',
        },
      },
    } as never)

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
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: 'app_db' },
          sessionDatabase: 'app_db',
          status: 'connected',
        },
      },
    } as never)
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
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: 'app_db' },
          sessionDatabase: 'app_db',
          status: 'connected',
        },
      },
    } as never)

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
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: 'app_db' },
          sessionDatabase: 'app_db',
          status: 'connected',
        },
      },
    } as never)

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
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: 'app_db' },
          sessionDatabase: 'app_db',
          status: 'connected',
        },
      },
    } as never)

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

// ---------------------------------------------------------------------------
// Issue 1: Parse-failure fallback does not block on cache loading
// ---------------------------------------------------------------------------

describe('completionService — parse-failure fallback while cache is unavailable', () => {
  it('returns fallback keywords immediately when cache is empty', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(EMPTY_CACHE)

    const items = await callService({
      text: 'SELECT * FRM',
      suggestions: null,
    })
    const labels = items.map(getLabel)

    expect(mockLoadCache()).not.toHaveBeenCalled()
    expect(labels).toContain('SELECT')
    expect(labels).toContain('UPDATE')
    expect(labels).not.toContain('users')
    expect(labels).not.toContain('app_db')
  })

  it('does not await pending cache load before returning parser keywords', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue({ ...EMPTY_CACHE, status: 'loading' })

    const neverSettlingLoad = new Promise<void>(() => undefined)
    mockGetPendingLoad().mockReturnValueOnce(neverSettlingLoad)

    const items = await callService({
      text: 'SELECT ',
      suggestions: buildSuggestions({ keywords: ['SELECT', 'UPDATE'], syntax: [] }),
    })
    const labels = items.map(getLabel)

    expect(mockGetPendingLoad()).not.toHaveBeenCalled()
    expect(labels).toContain('SELECT')
    expect(labels).toContain('UPDATE')
    expect(labels).not.toContain('Loading schema...')
  })
})

// ---------------------------------------------------------------------------
// Issue 2: Empty suggestions.keywords fallback to SQL_KEYWORDS
// ---------------------------------------------------------------------------

describe('completionService — empty keywords fallback', () => {
  it('falls back to SQL_KEYWORDS + SQL_BUILTIN_FUNCTIONS when suggestions.keywords is empty and no connectionId', async () => {
    const items = await callService({
      text: 'SE',
      suggestions: buildSuggestions({ keywords: [] }),
    })
    const labels = items.map(getLabel)

    const expectedCoreKeywords = ['SELECT', 'FROM', 'WHERE', 'INSERT']
    const expectedProceduralKeywords = [
      'DECLARE',
      'CALL',
      'CURSOR',
      'ELSEIF',
      'ITERATE',
      'LEAVE',
      'LOOP',
      'RETURN',
      'SIGNAL',
      'RESIGNAL',
      'WHILE',
    ]
    const expectedModernKeywords = [
      'LATERAL',
      'RECURSIVE',
      'INTERSECT',
      'EXCEPT',
      'QUALIFY',
      'TABLESAMPLE',
      'PARALLEL',
    ]
    const expectedBuiltinFunctions = ['CONCAT', 'NOW', 'JSON_EXTRACT', 'BIN_TO_UUID', 'REGEXP_LIKE']

    for (const expectedLabel of [
      ...expectedCoreKeywords,
      ...expectedProceduralKeywords,
      ...expectedModernKeywords,
      ...expectedBuiltinFunctions,
    ]) {
      expect(labels).toContain(expectedLabel)
    }

    expect(new Set(labels).size).toBe(labels.length)

    // All should be keyword or function items
    expect(
      items.every(
        (item) =>
          item.kind === languages.CompletionItemKind.Keyword ||
          item.kind === languages.CompletionItemKind.Function
      )
    ).toBe(true)
  })

  it('uses parser-provided keywords when they are non-empty', async () => {
    const items = await callService({
      text: 'SE',
      suggestions: buildSuggestions({ keywords: ['SELECT', 'SET'] }),
    })
    const labels = items.map(getLabel)

    expect(labels).toEqual(['SELECT', 'SET'])
  })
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
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: 'app_db' },
          sessionDatabase: 'app_db',
          status: 'connected',
        },
      },
    } as never)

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
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: 'app_db' },
          sessionDatabase: 'app_db',
          status: 'connected',
        },
      },
    } as never)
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
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: 'app_db' },
          status: 'connected',
        },
      },
    } as never)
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
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: null },
          sessionDatabase: null,
          status: 'connected',
        },
      },
    } as never)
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

// ---------------------------------------------------------------------------
// Issue: Unqualified table dot-notation prefers activeDatabase
// ---------------------------------------------------------------------------

describe('completionService — dot notation prefers activeDatabase for unqualified tables', () => {
  const MULTI_SCHEMA_CACHE = {
    status: 'ready' as const,
    databases: ['db_alpha', 'db_beta'],
    tables: {
      db_alpha: [
        { name: 'users', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 100, dataSize: 1024 },
      ],
      db_beta: [
        { name: 'users', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 200, dataSize: 2048 },
      ],
    },
    columns: {
      'db_alpha.users': [
        { name: 'alpha_id', dataType: 'int' },
        { name: 'alpha_email', dataType: 'varchar(255)' },
      ],
      'db_beta.users': [
        { name: 'beta_id', dataType: 'int' },
        { name: 'beta_name', dataType: 'varchar(100)' },
      ],
    },
    routines: {},
    foreignKeys: {},
    indexes: {},
  }

  it('unqualified table dot-notation prefers activeDatabase over other databases', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(MULTI_SCHEMA_CACHE)
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: 'db_beta' },
          sessionDatabase: 'db_beta',
          status: 'connected',
        },
      },
    } as never)

    // Type "users." — both db_alpha and db_beta have a "users" table.
    // With activeDatabase = db_beta, columns from db_beta.users should be returned.
    const items = await callService({
      text: 'SELECT users.',
      suggestions: buildSuggestions({ syntax: [], keywords: [] }),
      entities: null,
      triggerChar: '.',
    })
    const labels = items.map(getLabel)
    expect(labels).toContain('beta_id')
    expect(labels).toContain('beta_name')
    // Should NOT include columns from db_alpha.users
    expect(labels).not.toContain('alpha_id')
    expect(labels).not.toContain('alpha_email')
  })

  it('unqualified table dot-notation falls back to first match when no activeDatabase', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(MULTI_SCHEMA_CACHE)
    // No activeDatabase set
    ConnectionStoreModule.useConnectionStore.setState({ activeConnections: {} } as never)

    const items = await callService({
      text: 'SELECT users.',
      suggestions: buildSuggestions({ syntax: [], keywords: [] }),
      entities: null,
      triggerChar: '.',
    })
    const labels = items.map(getLabel)
    // Should return columns from the first database in the list (db_alpha)
    expect(labels).toContain('alpha_id')
    expect(labels).toContain('alpha_email')
    expect(labels).not.toContain('beta_id')
    expect(labels).not.toContain('beta_name')
  })

  it('addColumnsForTable prefers activeDatabase for unqualified table refs in column context', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(MULTI_SCHEMA_CACHE)
    ConnectionStoreModule.useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: {
          id: TEST_CONNECTION_ID,
          profile: { defaultDatabase: 'db_beta' },
          sessionDatabase: 'db_beta',
          status: 'connected',
        },
      },
    } as never)

    // Entity references unqualified "users" table in caret statement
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
    // activeDatabase is db_beta, so db_beta.users columns should come first
    expect(labels).toContain('beta_id')
    expect(labels).toContain('beta_name')
    // db_alpha.users columns are also added (addColumnsForTable iterates all)
    expect(labels).toContain('alpha_id')
    expect(labels).toContain('alpha_email')
  })
})

// ---------------------------------------------------------------------------
// Issue: Dot-notation activated on manual invoke (no triggerCharacter)
// ---------------------------------------------------------------------------

describe('completionService — dot-notation on manual invoke (Ctrl+Space)', () => {
  it('dot-notation activated when cursor is in middle of dotted word (manual invoke)', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    // User typed "users.em" and then pressed Ctrl+Space (no triggerCharacter).
    // The cursor is at col 9 ("users.em|"), triggerCharacter is undefined.
    // hasDottedPrefixBeforeWord should detect "users." before "em".
    const items = await callService({
      text: 'SELECT users.em',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
        keywords: [],
      }),
      entities: null,
    })
    const labels = items.map(getLabel)
    // Should still resolve "users." columns via dot-notation
    expect(labels).toContain('id')
    expect(labels).toContain('email')
    expect(labels).toContain('name')
    // Should NOT include columns from other tables
    expect(labels).not.toContain('title')
    expect(labels).not.toContain('event_id')
  })

  it('dot-notation activated for db. prefix on manual invoke', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    // User typed "app_db.us" and hit Ctrl+Space
    const items = await callService({
      text: 'SELECT * FROM app_db.us',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.TABLE, wordRanges: [] }],
        keywords: [],
      }),
      entities: null,
    })
    const labels = items.map(getLabel)
    // Should resolve "app_db." → tables from app_db
    expect(labels).toContain('users')
    expect(labels).toContain('products')
    expect(labels).not.toContain('events')
  })

  it('no false positive for non-dotted text on manual invoke', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)
    mockUseSchemaStoreGetState().mockReturnValue({
      connectionStates: {
        [TEST_CONNECTION_ID]: {
          selectedNodeId: 'database:app_db:app_db',
        },
      },
    })

    // User typed "SELECT " and hit Ctrl+Space — no dot in the text
    const items = await callService({
      text: 'SELECT ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.TABLE, wordRanges: [] }],
        keywords: ['FROM'],
      }),
      entities: null,
    })
    const labels = items.map(getLabel)
    // Should return normal table suggestions + keywords (not dot-notation)
    expect(labels).toContain('users')
    expect(labels).toContain('products')
    expect(labels).not.toContain('events')
    expect(labels).toContain('FROM')
  })
})

describe('backtick quoting (editor.autocompleteBackticks)', () => {
  function assertQuotedItem(item: ICompletionItem | undefined, rawName: string): void {
    expect(item).toBeDefined()
    expect(item?.insertText).toBe('`' + rawName + '`')
    expect(item?.filterText).toBe(rawName)
  }

  beforeEach(() => {
    resetModelConnections()
    mockGetPendingLoad().mockReturnValue(null)
    mockLoadCache().mockResolvedValue(undefined)
    mockGetCache().mockReturnValue(READY_CACHE)
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockUseSchemaStoreGetState().mockReturnValue({
      connectionStates: {
        [TEST_CONNECTION_ID]: { selectedNodeId: 'database:app_db:' },
      },
    })
    mockParseNodeId().mockImplementation((nodeId: string) => {
      const [type, database, name] = nodeId.split(':')
      return { type: type as NodeType, database: database ?? '', name: name ?? '' }
    })
    // Enable backtick quoting
    resetSettingsStore({ 'editor.autocompleteBackticks': 'true' })
  })

  afterEach(() => {
    // Reset store so other tests are unaffected
    resetSettingsStore()
    resetModelConnections()
  })

  it('wraps table, column, database, routine and dot-notation column names in backticks', async () => {
    const tableItems = await callService({
      text: 'SELECT * FROM ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.TABLE, wordRanges: [] }],
      }),
    })
    const columnItems = await callService({
      text: 'SELECT  FROM users',
      position: atEndOf('SELECT '),
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
      }),
      entities: [buildEntity(EntityContextType.TABLE, 'users', true)],
    })
    const databaseItems = await callService({
      text: 'USE ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.DATABASE, wordRanges: [] }],
      }),
    })
    const routineItems = await callService({
      text: 'SELECT ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.FUNCTION, wordRanges: [] }],
      }),
    })
    const dotNotationItems = await callService({
      text: 'SELECT users.',
      suggestions: buildSuggestions(),
      entities: null,
      triggerChar: '.',
    })

    assertQuotedItem(
      tableItems.find((item) => getLabel(item) === 'users'),
      'users'
    )
    assertQuotedItem(
      columnItems.find((item) => getLabel(item) === 'id'),
      'id'
    )
    assertQuotedItem(
      databaseItems.find((item) => getLabel(item) === 'app_db'),
      'app_db'
    )
    assertQuotedItem(
      routineItems.find((item) => getLabel(item) === 'get_user_count'),
      'get_user_count'
    )
    assertQuotedItem(
      dotNotationItems.find((item) => getLabel(item) === 'id'),
      'id'
    )
  })

  it('does NOT wrap SQL keywords', async () => {
    const items = await callService({
      text: 'SELECT ',
      suggestions: buildSuggestions({ keywords: ['SELECT', 'FROM', 'WHERE'] }),
    })
    const kwItem = items.find((item) => getLabel(item) === 'SELECT')
    expect(kwItem).toBeDefined()
    expect(kwItem!.insertText).toBe('SELECT')
    expect(kwItem?.filterText).toBeUndefined()
  })

  it('escapes internal backticks in identifier names', async () => {
    // Simulate a cache with a table name containing a backtick
    const cacheWithBacktick = {
      ...READY_CACHE,
      tables: {
        ...READY_CACHE.tables,
        app_db: [
          ...READY_CACHE.tables.app_db,
          {
            name: 'weird`table',
            engine: 'InnoDB',
            charset: 'utf8mb4',
            rowCount: 0,
            dataSize: 0,
          },
        ],
      },
    }
    mockGetCache().mockReturnValue(cacheWithBacktick)

    const items = await callService({
      text: 'SELECT * FROM ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.TABLE, wordRanges: [] }],
      }),
    })
    const tblItem = items.find((item) => getLabel(item) === 'weird`table')
    expect(tblItem).toBeDefined()
    expect(tblItem!.insertText).toBe('`weird``table`')
    expect(tblItem?.filterText).toBe('weird`table')
  })

  it('does NOT wrap items when quoteIdentifiers is false (default)', async () => {
    // Override store back to false
    resetSettingsStore({ 'editor.autocompleteBackticks': 'false' })

    const items = await callService({
      text: 'SELECT * FROM ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.TABLE, wordRanges: [] }],
      }),
    })
    const tableItem = items.find((item) => getLabel(item) === 'users')
    expect(tableItem).toBeDefined()
    expect(tableItem!.insertText).toBeUndefined()
    expect(tableItem?.filterText).toBeUndefined()
  })
})
