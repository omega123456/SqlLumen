import { describe, it, expect, beforeEach } from 'vitest'
import { requireDefined } from '../../../helpers/assertion-utils'
import {
  _parseFunctionContext,
  isEscapedChar,
} from '../../../../components/query-editor/signature-help-provider'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  POSITION_AFTER_THREE_CHARACTERS,
  capturedProvider,
  mockToken,
  documentationText,
  provideHelp,
  requireHelp,
  mockGetModelConnectionId,
  setUpSignatureHelpTest,
} from './test-helpers'

beforeEach(() => {
  setUpSignatureHelpTest()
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
