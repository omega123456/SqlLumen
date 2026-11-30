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
    const sql = 'SELECT FUNC(`col name`, '
    const result = requireDefined(_parseFunctionContext(sql, sql.length), 'function context')
    expect(result.functionName).toBe('FUNC')
    expect(result.activeParameter).toBe(1)
  })

  it('does not count parameters inside -- line comment', () => {
    const sql = 'SELECT FUNC(a, -- b, c\n'
    const result = requireDefined(_parseFunctionContext(sql, sql.length), 'function context')
    expect(result.activeParameter).toBe(1)
  })

  it('treats -- without trailing space as NOT a comment (MySQL rule)', () => {
    const sql = 'SELECT FUNC(--x,\n'
    const result = requireDefined(_parseFunctionContext(sql, sql.length), 'function context')
    expect(result.activeParameter).toBe(1)
  })

  it('does not miscount comma inside doubled-quote string', () => {
    const sql = "SELECT FUNC('it''s cool, right', x)"
    const result = requireDefined(_parseFunctionContext(sql, sql.length - 1), 'function context')
    expect(result.activeParameter).toBe(1)
  })

  it('handles even backslash run before closing single quote (forward scan)', () => {
    const sql = String.raw`FUNC('C:\\temp\\', x)`
    const cursorBeforeClosingParen = sql.length - 1
    const result = requireDefined(
      _parseFunctionContext(sql, cursorBeforeClosingParen),
      'function context'
    )
    expect(result.functionName).toBe('FUNC')
    expect(result.activeParameter).toBe(1)
  })
})

describe('isEscapedChar', () => {
  it('returns false when no backslashes precede pos', () => {
    expect(isEscapedChar("abc'", POSITION_AFTER_THREE_CHARACTERS)).toBe(false)
  })

  it('returns true for three backslashes (odd)', () => {
    expect(isEscapedChar("\\\\\\\\'", POSITION_AFTER_THREE_CHARACTERS)).toBe(true)
  })
})

describe('signature help provider registration', () => {
  it('was registered with correct trigger characters', () => {
    expect(capturedProvider).toBeDefined()
    expect(capturedProvider.signatureHelpTriggerCharacters).toEqual(['(', ','])
    expect(capturedProvider.signatureHelpRetriggerCharacters).toEqual([','])
    expect(typeof capturedProvider.provideSignatureHelp).toBe('function')
  })
})

describe('provideSignatureHelp — built-in functions', () => {
  it('returns undefined for unknown function without connection', async () => {
    const result = await provideHelp('SELECT unknown_func(')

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
    result.dispose()
  })
})
