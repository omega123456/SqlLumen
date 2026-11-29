import { resetModelConnections } from '../../../../components/query-editor/completion-service'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { languages } from 'monaco-editor'
import { registerModelConnection } from '../../../../components/query-editor/completion-service'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  getLabel,
  buildSuggestions,
  callService,
  READY_CACHE,
  EMPTY_CACHE,
  mockGetCache,
  mockGetPendingLoad,
  mockLoadCache,
  setUpCompletionServiceTest,
} from './test-helpers'

beforeEach(() => {
  setUpCompletionServiceTest()
})
afterEach(() => {
  resetModelConnections()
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
