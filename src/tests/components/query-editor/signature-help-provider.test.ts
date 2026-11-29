import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as monaco from 'monaco-editor'

import * as RoutineParameterCacheModule from '../../../components/query-editor/routine-parameter-cache'
import * as SchemaMetadataCacheModule from '../../../components/query-editor/schema-metadata-cache'
import * as SchemaCacheBootstrapModule from '../../../lib/schema-cache-bootstrap'
import * as CompletionServiceModule from '../../../components/query-editor/completion-service'
import * as ConnectionStoreModule from '../../../stores/connection-store'
import { requireDefined } from '../../helpers/assertion-utils'
import { makeActiveConnection, resetConnectionStore } from '../../helpers/connection-test-utils'
import {
  EMPTY_SCHEMA_CACHE,
  EMPTY_SIGNATURE_HELP_CONTEXT,
  makeMonacoPosition,
  makeMonacoTextModel,
  spiedFn,
} from '../../helpers/monaco-fakes'

import {
  _parseFunctionContext,
  isEscapedChar,
} from '../../../components/query-editor/signature-help-provider'
import { TEST_CONNECTION_ID, TEST_DATABASE } from '../../helpers/test-constants'

const POSITION_AFTER_THREE_CHARACTERS = 3

const registrationCalls = vi.mocked(monaco.languages.registerSignatureHelpProvider).mock.calls
const capturedProvider = registrationCalls[0][1]

function mockModel(sql: string): monaco.editor.ITextModel {
  return makeMonacoTextModel(sql, {
    uri: 'file:///test.sql',
    getOffsetAt: () => sql.length,
  })
}

function mockToken(cancelled = false) {
  return { isCancellationRequested: cancelled, onCancellationRequested: vi.fn() }
}

function documentationText(documentation: string | monaco.IMarkdownString | undefined): string {
  if (!documentation) return ''
  if (typeof documentation === 'string') return documentation
  return documentation.value
}

async function provideHelp(
  sql: string,
  token: monaco.CancellationToken = mockToken()
): Promise<monaco.languages.SignatureHelpResult | null | undefined> {
  return capturedProvider.provideSignatureHelp(
    mockModel(sql),
    makeMonacoPosition(),
    token,
    EMPTY_SIGNATURE_HELP_CONTEXT
  )
}

async function requireHelp(sql: string): Promise<monaco.languages.SignatureHelpResult> {
  return requireDefined(await provideHelp(sql), `signature help for "${sql}"`)
}

function setSessionDatabase(sessionDatabase: string): void {
  ConnectionStoreModule.useConnectionStore.setState({
    activeConnections: {
      [TEST_CONNECTION_ID]: makeActiveConnection({ sessionDatabase: sessionDatabase }),
    },
  })
}

function mockGetRoutineParameters() {
  return spiedFn(RoutineParameterCacheModule, 'getRoutineParameters')
}

function mockGetCache() {
  return spiedFn(SchemaMetadataCacheModule, 'getCache')
}

function mockGetPendingLoad() {
  return spiedFn(SchemaMetadataCacheModule, 'getPendingLoad')
}

function mockGetModelConnectionId() {
  return spiedFn(CompletionServiceModule, 'getModelConnectionId')
}

beforeEach(() => {
  vi.spyOn(RoutineParameterCacheModule, 'getRoutineParameters').mockReset().mockResolvedValue(null)
  vi.spyOn(SchemaMetadataCacheModule, 'getCache')
    .mockReset()
    .mockReturnValue({ ...EMPTY_SCHEMA_CACHE, status: 'ready' })
  vi.spyOn(SchemaMetadataCacheModule, 'getPendingLoad').mockReset().mockReturnValue(null)
  vi.spyOn(SchemaMetadataCacheModule, 'loadCache').mockReset().mockResolvedValue(undefined)
  vi.spyOn(SchemaCacheBootstrapModule, 'getPendingBootstrap').mockReset().mockReturnValue(null)
  vi.spyOn(CompletionServiceModule, 'getModelConnectionId').mockReset().mockReturnValue(undefined)
  vi.spyOn(CompletionServiceModule, 'getSelectedDatabase').mockReset().mockReturnValue(null)

  resetConnectionStore()
})

// ---------------------------------------------------------------------------
// Tests for _parseFunctionContext
// ---------------------------------------------------------------------------

describe('_parseFunctionContext', () => {
  it('returns null for empty string', () => {
    expect(_parseFunctionContext('', 0)).toBeNull()
  })

  it('ignores commas inside block comments', () => {
    const sql = 'SELECT FUNC(/* a, b */ '
    const result = requireDefined(_parseFunctionContext(sql, sql.length), 'function context')
    expect(result.activeParameter).toBe(0)
  })

  it('handles backtick-quoted identifiers', () => {
    const sql = 'SELECT `my_func`('
    const result = requireDefined(_parseFunctionContext(sql, sql.length), 'function context')
    expect(result.functionName).toBe('my_func')
  })

  it('skips backtick-quoted identifiers in backward paren scan', () => {
    // Backtick-quoted identifiers should be skipped when scanning backward for the open paren
    const sql = 'SELECT FUNC(`col name`, '
    const result = requireDefined(_parseFunctionContext(sql, sql.length), 'function context')
    expect(result.functionName).toBe('FUNC')
    expect(result.activeParameter).toBe(1)
  })

  // -------------------------------------------------------------------------
  // Fix 1 — line comment handling in backward scan
  // -------------------------------------------------------------------------

  it('does not count parameters inside -- line comment', () => {
    const sql = 'SELECT FUNC(a, -- b, c\n'
    const result = requireDefined(_parseFunctionContext(sql, sql.length), 'function context')
    expect(result.activeParameter).toBe(1) // only the comma before "-- " counts
  })

  it('treats -- without trailing space as NOT a comment (MySQL rule)', () => {
    // --x is not a comment in MySQL; it should be treated as identifiers/operators
    const sql = 'SELECT FUNC(--x,\n'
    const result = requireDefined(_parseFunctionContext(sql, sql.length), 'function context')
    // --x is not a comment so the comma after it counts
    expect(result.activeParameter).toBe(1)
  })

  // -------------------------------------------------------------------------
  // Fix 2 — doubled-quote escape handling in countActiveParameter
  // -------------------------------------------------------------------------

  it('does not miscount comma inside doubled-quote string', () => {
    // FUNC('it''s cool, right', x) — one string arg with comma inside, then x
    const sql = "SELECT FUNC('it''s cool, right', x)"
    const result = requireDefined(_parseFunctionContext(sql, sql.length - 1), 'function context')
    expect(result.activeParameter).toBe(1) // x is param index 1
  })

  // -------------------------------------------------------------------------
  // Fix 3 — backslash-escaped quote handling in findLineCommentStart
  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // Fix 4 — backslash-escaped double-quote handling in backward scan
  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // Fix 5 — backslash-escaped double-quote in countActiveParameter forward scan
  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // Fix 6 — even backslash runs before quotes should not be treated as escapes
  // -------------------------------------------------------------------------

  it('handles even backslash run before closing single quote (forward scan)', () => {
    // SQL text: FUNC('C:\\temp\\', x) — two backslashes before closing '
    // The \\\\ in JS becomes \\ in the actual string
    const sql = "FUNC('C:\\\\temp\\\\', x)"
    // Cursor before closing paren
    const result = requireDefined(_parseFunctionContext(sql, sql.length - 1), 'function context')
    expect(result.functionName).toBe('FUNC')
    // The comma between the string and x is outside the string → activeParameter = 1
    expect(result.activeParameter).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// Tests for isEscapedChar helper
// ---------------------------------------------------------------------------

describe('isEscapedChar', () => {
  it('returns false when no backslashes precede pos', () => {
    expect(isEscapedChar("abc'", POSITION_AFTER_THREE_CHARACTERS)).toBe(false)
  })

  it('returns true for three backslashes (odd)', () => {
    expect(isEscapedChar("\\\\\\\\'", POSITION_AFTER_THREE_CHARACTERS)).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// Tests for the provider callback
// ---------------------------------------------------------------------------

describe('signature help provider registration', () => {
  it('was registered with correct trigger characters', () => {
    // Provider was captured at module level — verify properties
    expect(capturedProvider).toBeDefined()
    expect(capturedProvider.signatureHelpTriggerCharacters).toEqual(['(', ','])
    expect(capturedProvider.signatureHelpRetriggerCharacters).toEqual([','])
    expect(typeof capturedProvider.provideSignatureHelp).toBe('function')
  })
})

describe('provideSignatureHelp — built-in functions', () => {
  it('returns undefined for unknown function without connection', async () => {
    const result = await provideHelp('SELECT unknown_func(')

    // No builtin match, no connectionId → undefined
    expect(result).toBeUndefined()
  })

  it('returns undefined when cursor is not inside any function call', async () => {
    const result = await provideHelp('SELECT * FROM t WHERE ')

    expect(result).toBeUndefined()
  })
})

describe('provideSignatureHelp — cancellation', () => {
  it('returns undefined when token is cancelled', async () => {
    mockGetModelConnectionId().mockReturnValue(TEST_CONNECTION_ID)
    const result = await provideHelp('SELECT unknown_func(', mockToken(true))

    expect(result).toBeUndefined()
  })
})

describe('provideSignatureHelp — built-in function has documentation', () => {
  it('includes return type and documentation in built-in signature', async () => {
    const result = await requireHelp('SELECT ABS(')
    const doc = documentationText(result.value.signatures[0].documentation)
    expect(doc).toContain('NUMERIC')
    expect(doc).toContain('absolute value')
  })
})

describe('provideSignatureHelp — case insensitive', () => {
  it('matches built-in functions case-insensitively', async () => {
    const result = await requireHelp('SELECT concat(')
    expect(result.value.signatures[0].label).toContain('CONCAT')
  })
})

describe('provideSignatureHelp — dispose method', () => {
  it('result has a dispose method', async () => {
    const result = await requireHelp('SELECT CONCAT(')
    expect(typeof result.dispose).toBe('function')
    // Should not throw
    result.dispose()
  })
})

// ---------------------------------------------------------------------------
// Tests for stored routine lookup paths
// ---------------------------------------------------------------------------

describe('provideSignatureHelp — database-qualified stored routine', () => {
  it('returns undefined when database-qualified routine is not found', async () => {
    mockGetModelConnectionId().mockReturnValue(TEST_CONNECTION_ID)
    setSessionDatabase('mydb')
    mockGetRoutineParameters().mockResolvedValue(null)

    const result = await provideHelp('SELECT mydb.unknown_func(')

    expect(result).toBeUndefined()
  })

  it('returns undefined when cancelled during database-qualified lookup', async () => {
    mockGetModelConnectionId().mockReturnValue(TEST_CONNECTION_ID)
    setSessionDatabase('mydb')
    // Simulate slow fetch — token becomes cancelled before result
    let resolveRoutine: ((value: unknown) => void) | undefined
    mockGetRoutineParameters().mockReturnValue(
      new Promise((resolve) => {
        resolveRoutine = resolve
      })
    )

    const token = mockToken(false)
    const promise = provideHelp('SELECT mydb.my_func(', token)

    // Cancel while waiting
    token.isCancellationRequested = true
    requireDefined(
      resolveRoutine,
      'resolveRoutine'
    )({
      parameters: [{ name: 'x', dataType: 'INT', mode: null }],
      returnType: 'INT',
    })

    const result = await promise
    expect(result).toBeUndefined()
  })
})

describe('provideSignatureHelp — unqualified stored routine via cache', () => {
  it('returns signature when routine found in session database via cache', async () => {
    mockGetModelConnectionId().mockReturnValue(TEST_CONNECTION_ID)
    setSessionDatabase(TEST_DATABASE)
    mockGetCache().mockReturnValue({
      ...EMPTY_SCHEMA_CACHE,
      status: 'ready',
      routines: {
        testdb: [{ name: 'my_proc', routineType: 'PROCEDURE' }],
      },
    })
    mockGetRoutineParameters().mockResolvedValue({
      parameters: [
        { name: 'p1', dataType: 'VARCHAR(255)', mode: 'IN' },
        { name: 'p2', dataType: 'INT', mode: 'OUT' },
      ],
      returnType: null,
    })

    const result = await requireHelp('CALL my_proc(')

    expect(result.value.signatures[0].label).toContain('my_proc')
    expect(result.value.signatures[0].parameters.map((parameter) => parameter.label)).toEqual([
      'IN p1 VARCHAR(255)',
      'OUT p2 INT',
    ])
    expect(mockGetRoutineParameters()).toHaveBeenCalledWith({
      connectionId: TEST_CONNECTION_ID,
      database: TEST_DATABASE,
      routineName: 'my_proc',
      routineType: 'PROCEDURE',
    })
  })

  it('awaits pending cache load before lookup', async () => {
    mockGetModelConnectionId().mockReturnValue(TEST_CONNECTION_ID)
    setSessionDatabase(TEST_DATABASE)
    mockGetPendingLoad().mockReturnValue(Promise.resolve())
    mockGetCache().mockReturnValue({ ...EMPTY_SCHEMA_CACHE, status: 'ready' })

    const result = await provideHelp('SELECT some_func(')

    expect(result).toBeUndefined()
    expect(mockGetPendingLoad()).toHaveBeenCalledWith(TEST_CONNECTION_ID)
  })

  it('includes return type in documentation for functions', async () => {
    mockGetModelConnectionId().mockReturnValue(TEST_CONNECTION_ID)
    setSessionDatabase(TEST_DATABASE)
    mockGetCache().mockReturnValue({
      ...EMPTY_SCHEMA_CACHE,
      status: 'ready',
      routines: {
        testdb: [{ name: 'calc', routineType: 'FUNCTION' }],
      },
    })
    mockGetRoutineParameters().mockResolvedValue({
      parameters: [{ name: 'x', dataType: 'DECIMAL', mode: null }],
      returnType: 'DECIMAL(10,2)',
    })

    const result = await requireHelp('SELECT calc(')
    expect(documentationText(result.value.signatures[0].documentation)).toContain('DECIMAL(10,2)')
  })
})

// ---------------------------------------------------------------------------
// Tests for qualified CALL, same-name disambiguation, line comments (Fix 1/5)
// ---------------------------------------------------------------------------

describe('provideSignatureHelp — qualified CALL should look up procedure', () => {
  it('CALL mydb.my_proc( returns procedure signature from cache', async () => {
    mockGetModelConnectionId().mockReturnValue(TEST_CONNECTION_ID)
    setSessionDatabase(TEST_DATABASE)
    mockGetRoutineParameters().mockResolvedValue({
      parameters: [
        { name: 'p1', dataType: 'INT', mode: 'IN' },
        { name: 'p2', dataType: 'TEXT', mode: 'OUT' },
      ],
      returnType: null,
      routineType: 'PROCEDURE',
    })

    const result = await requireHelp('CALL mydb.my_proc(')

    expect(result.value.signatures[0].label).toContain('my_proc')
    expect(result.value.signatures[0].parameters.map((parameter) => parameter.label)).toEqual([
      'IN p1 INT',
      'OUT p2 TEXT',
    ])
    expect(mockGetRoutineParameters()).toHaveBeenCalledWith({
      connectionId: TEST_CONNECTION_ID,
      database: 'mydb',
      routineName: 'my_proc',
      routineType: 'PROCEDURE',
    })
  })
})

describe('provideSignatureHelp — same-name disambiguation', () => {
  it('unqualified non-CALL foo( prefers built-in FOO over stored routine', async () => {
    // The built-in map has FOO (e.g. ABS). Even if a stored routine named abs exists,
    // the unqualified non-CALL case should return the built-in.
    const result = await requireHelp('SELECT abs(')

    // The built-in ABS label includes the uppercase function name
    expect(result.value.signatures[0].label).toContain('ABS')
    // Should NOT have attempted a routine cache lookup
    expect(mockGetRoutineParameters()).not.toHaveBeenCalled()
  })
})

describe('provideSignatureHelp — line comment between name and paren', () => {
  it('FUNC -- comment then paren on next line resolves to built-in', async () => {
    const result = await requireHelp('SELECT CONCAT -- comment\n(')
    expect(result.value.signatures[0].label).toContain('CONCAT')
  })
})
