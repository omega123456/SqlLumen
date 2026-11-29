import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { languages } from 'monaco-editor'
import {
  registerModelConnection,
  unregisterModelConnection,
  resetModelConnections,
  onModelConnectionChange,
} from '../../../../components/query-editor/completion-service'
import { EntityContextType } from 'dt-sql-parser'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  getLabel,
  buildSuggestions,
  callService,
  READY_CACHE,
  EMPTY_CACHE,
  mockGetCache,
  setUpCompletionServiceTest,
} from './test-helpers'

beforeEach(() => {
  setUpCompletionServiceTest()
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
