import { describe, it, expect, beforeEach } from 'vitest'
import { requireDefined } from '../../../helpers/assertion-utils'
import { EMPTY_SCHEMA_CACHE } from '../../../helpers/monaco-fakes'
import { TEST_CONNECTION_ID, TEST_DATABASE } from '../../../helpers/test-constants'
import {
  mockToken,
  documentationText,
  provideHelp,
  requireHelp,
  setSessionDatabase,
  mockGetRoutineParameters,
  mockGetCache,
  mockGetPendingLoad,
  mockGetModelConnectionId,
  setUpSignatureHelpTest,
} from './test-helpers'

beforeEach(() => {
  setUpSignatureHelpTest()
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
