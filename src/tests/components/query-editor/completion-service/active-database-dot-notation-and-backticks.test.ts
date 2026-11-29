import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { languages } from 'monaco-editor'
import { requireDefined } from '../../../helpers/assertion-utils'
import * as ConnectionStoreModule from '../../../../stores/connection-store'
import {
  registerModelConnection,
  resetModelConnections,
} from '../../../../components/query-editor/completion-service'
import { EntityContextType } from 'dt-sql-parser'
import type { ICompletionItem } from 'monaco-sql-languages'
import type { NodeType } from '../../../../types/schema'
import { resetSettingsStore } from '../../../helpers/settings-test-utils'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  getLabel,
  atEndOf,
  buildSuggestions,
  buildEntity,
  callService,
  READY_CACHE,
  mockGetCache,
  mockGetPendingLoad,
  mockLoadCache,
  mockUseSchemaStoreGetState,
  mockParseNodeId,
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
    setActiveConnectionDatabase('db_beta')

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
    ConnectionStoreModule.useConnectionStore.setState({ activeConnections: {} })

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
    setActiveConnectionDatabase('db_beta')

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
    const kwItem = requireDefined(
      items.find((item) => getLabel(item) === 'SELECT'),
      'SELECT item'
    )
    expect(kwItem.insertText).toBe('SELECT')
    expect(kwItem.filterText).toBeUndefined()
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
    const tblItem = requireDefined(
      items.find((item) => getLabel(item) === 'weird`table'),
      'weird`table item'
    )
    expect(tblItem.insertText).toBe('`weird``table`')
    expect(tblItem.filterText).toBe('weird`table')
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
    const tableItem = requireDefined(
      items.find((item) => getLabel(item) === 'users'),
      'users item'
    )
    expect(tableItem.insertText).toBeUndefined()
    expect(tableItem.filterText).toBeUndefined()
  })
})
