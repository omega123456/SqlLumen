import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  getRoutineParameters,
  getCachedRoutineParameters,
  invalidateRoutineCache,
  _clearAllRoutineCaches,
} from '../../../components/query-editor/routine-parameter-cache'
import type { RoutineParameter } from '../../../types/schema'
import type { RoutineParametersWithFoundResponse } from '../../../lib/object-editor-commands'

import * as ObjectEditorCommandsModule from '../../../lib/object-editor-commands'
import * as AppLogCommandsModule from '../../../lib/app-log-commands'
import { spiedFn } from '../../helpers/monaco-fakes'
import { requireDefined } from '../../helpers/assertion-utils'
import { silenceConsole } from '../../helpers/console-test-utils'
import {
  CONN2_MY_PROC_REQUEST,
  FUNCTION_ARGUMENT_PARAMETERS,
  FUNCTION_PARAMETER_ROWS,
  MISSING_PROC_REQUEST,
  MY_FUNC_REQUEST,
  NONEXISTENT_FUNC_REQUEST,
  PROCEDURE_PARAMETER_ROWS,
} from './routine-parameter-cache.fixtures'

/** Helper to wrap parameters in the { parameters, found } response shape. */
function foundResponse(parameters: RoutineParameter[]): RoutineParametersWithFoundResponse {
  return { parameters: parameters, found: true }
}

function notFoundResponse(): RoutineParametersWithFoundResponse {
  return { parameters: [], found: false }
}

beforeEach(() => {
  _clearAllRoutineCaches()
  vi.spyOn(ObjectEditorCommandsModule, 'getRoutineParametersWithReturnType')
    .mockReset()
    .mockResolvedValue(foundResponse([]))
  vi.spyOn(AppLogCommandsModule, 'logFrontend')
    .mockReset()
    .mockImplementation(() => {})
})

function mockGetRoutineParams() {
  return spiedFn(ObjectEditorCommandsModule, 'getRoutineParametersWithReturnType')
}

describe('routine-parameter-cache', () => {
  const mockFunctionRows = FUNCTION_PARAMETER_ROWS
  const mockProcedureRows = PROCEDURE_PARAMETER_ROWS

  it('should deduplicate concurrent requests for the same key', async () => {
    let resolveIpc!: (value: RoutineParametersWithFoundResponse) => void
    mockGetRoutineParams().mockReturnValue(
      new Promise<RoutineParametersWithFoundResponse>((resolve) => {
        resolveIpc = resolve
      })
    )

    const firstLookup = getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'my_func',
      routineType: 'function',
    })
    const duplicateLookup = getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'my_func',
      routineType: 'function',
    })

    resolveIpc(foundResponse(mockFunctionRows))

    const [firstResult, duplicateResult] = await Promise.all([firstLookup, duplicateLookup])

    expect(firstResult).toBe(duplicateResult)
    expect(mockGetRoutineParams().mock.calls).toEqual([MY_FUNC_REQUEST])
  })

  it('should invalidate all entries for a connection but not others', async () => {
    mockGetRoutineParams()
      .mockResolvedValueOnce(foundResponse(mockFunctionRows))
      .mockResolvedValueOnce(foundResponse(mockProcedureRows))
      .mockResolvedValueOnce(foundResponse(mockFunctionRows))

    const initialFirstConnectionEntry = await getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'my_func',
      routineType: 'function',
    })
    const initialSecondConnectionEntry = await getRoutineParameters({
      connectionId: 'conn2',
      database: 'mydb',
      routineName: 'my_proc',
      routineType: 'procedure',
    })

    expect(initialFirstConnectionEntry).not.toBeNull()
    expect(initialSecondConnectionEntry).not.toBeNull()

    invalidateRoutineCache('conn1')

    // conn1 entry should be cleared — fetches again
    const refetchedFirstConnectionEntry = await getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'my_func',
      routineType: 'function',
    })
    expect(mockGetRoutineParams().mock.calls).toEqual([
      MY_FUNC_REQUEST,
      CONN2_MY_PROC_REQUEST,
      MY_FUNC_REQUEST,
    ])
    expect(refetchedFirstConnectionEntry).not.toBe(initialFirstConnectionEntry)

    // conn2 entry should still be cached — no additional fetch
    const cachedSecondConnectionEntry = await getRoutineParameters({
      connectionId: 'conn2',
      database: 'mydb',
      routineName: 'my_proc',
      routineType: 'procedure',
    })
    expect(cachedSecondConnectionEntry).toBe(initialSecondConnectionEntry)
    expect(mockGetRoutineParams().mock.calls).toEqual([
      MY_FUNC_REQUEST,
      CONN2_MY_PROC_REQUEST,
      MY_FUNC_REQUEST,
    ])
  })

  it('should succeed on retry after a transient IPC failure', async () => {
    silenceConsole()

    // First call fails (transient error)
    mockGetRoutineParams().mockRejectedValueOnce(new Error('Connection refused'))
    const failedAttemptEntry = await getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'my_func',
      routineType: 'function',
    })
    expect(failedAttemptEntry).toBeNull()
    expect(mockGetRoutineParams().mock.calls).toEqual([MY_FUNC_REQUEST])

    // Second call succeeds — the failed fetch was NOT cached
    mockGetRoutineParams().mockResolvedValueOnce(foundResponse(mockFunctionRows))
    const retriedEntry = requireDefined(
      await getRoutineParameters({
        connectionId: 'conn1',
        database: 'mydb',
        routineName: 'my_func',
        routineType: 'function',
      }),
      'retriedEntry'
    )
    expect(retriedEntry.parameters).toEqual(FUNCTION_ARGUMENT_PARAMETERS)
    expect(retriedEntry.returnType).toBe('int')
    expect(mockGetRoutineParams().mock.calls).toEqual([MY_FUNC_REQUEST, MY_FUNC_REQUEST])

    // Third call hits the cache (retriedEntry was properly cached on success)
    const cachedEntry = await getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'my_func',
      routineType: 'function',
    })
    expect(cachedEntry).toBe(retriedEntry)
    expect(mockGetRoutineParams().mock.calls).toEqual([MY_FUNC_REQUEST, MY_FUNC_REQUEST])
  })

  it('should not repopulate cache if invalidation occurs during fetch', async () => {
    let resolveIpc!: (value: RoutineParametersWithFoundResponse) => void
    mockGetRoutineParams().mockReturnValue(
      new Promise<RoutineParametersWithFoundResponse>((resolve) => {
        resolveIpc = resolve
      })
    )

    const fetchPromise = getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'my_func',
      routineType: 'function',
    })

    // Invalidate while fetch is in-flight
    invalidateRoutineCache('conn1')

    // Now resolve the fetch
    resolveIpc(foundResponse(mockFunctionRows))

    const result = await fetchPromise
    // Result is null because invalidation happened during fetch
    expect(result).toBeNull()

    // Cache should still be empty for this key — next call should trigger a new fetch
    mockGetRoutineParams().mockResolvedValue(foundResponse(mockFunctionRows))
    const freshResult = await getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'my_func',
      routineType: 'function',
    })
    expect(freshResult).not.toBeNull()
    expect(mockGetRoutineParams().mock.calls).toEqual([MY_FUNC_REQUEST, MY_FUNC_REQUEST])
  })

  // -------------------------------------------------------------------------
  // Fix 2 — empty function lookup returns null without caching
  // -------------------------------------------------------------------------

  it('should not discard a valid conn2 fetch when conn1 is invalidated concurrently', async () => {
    // Start in-flight fetches for both conn1 and conn2
    let resolveInvalidatedConnection!: (value: RoutineParametersWithFoundResponse) => void
    let resolveUnaffectedConnection!: (value: RoutineParametersWithFoundResponse) => void

    mockGetRoutineParams()
      .mockReturnValueOnce(
        new Promise<RoutineParametersWithFoundResponse>((resolve) => {
          resolveInvalidatedConnection = resolve
        })
      )
      .mockReturnValueOnce(
        new Promise<RoutineParametersWithFoundResponse>((resolve) => {
          resolveUnaffectedConnection = resolve
        })
      )

    const invalidatedConnectionFetch = getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'my_func',
      routineType: 'function',
    })
    const unaffectedConnectionFetch = getRoutineParameters({
      connectionId: 'conn2',
      database: 'mydb',
      routineName: 'my_func',
      routineType: 'function',
    })

    // Invalidate conn1 while both fetches are in-flight
    invalidateRoutineCache('conn1')

    // Resolve both fetches
    resolveInvalidatedConnection(foundResponse(mockFunctionRows))
    resolveUnaffectedConnection(foundResponse(mockFunctionRows))

    const invalidatedConnectionResult = await invalidatedConnectionFetch
    const unaffectedConnectionResult = requireDefined(
      await unaffectedConnectionFetch,
      'unaffectedConnectionResult'
    )

    // conn1 fetch should be discarded (invalidated during flight)
    expect(invalidatedConnectionResult).toBeNull()

    // conn2 fetch should succeed — its generation was NOT affected
    expect(unaffectedConnectionResult.parameters).toEqual(FUNCTION_ARGUMENT_PARAMETERS)
    expect(unaffectedConnectionResult.returnType).toBe('int')
  })

  it('should return null for function lookup with zero rows (not found)', async () => {
    mockGetRoutineParams().mockResolvedValue(foundResponse([]))

    const entry = await getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'nonexistent',
      routineType: 'function',
    })
    expect(entry).toBeNull()

    // Should NOT be cached — next call should fetch again
    mockGetRoutineParams().mockResolvedValue(foundResponse([]))
    const entry2 = await getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'nonexistent',
      routineType: 'function',
    })
    expect(entry2).toBeNull()
    expect(mockGetRoutineParams().mock.calls).toEqual([
      NONEXISTENT_FUNC_REQUEST,
      NONEXISTENT_FUNC_REQUEST,
    ])
  })

  // -------------------------------------------------------------------------
  // Fix — missing procedure returns found=false, treated as cache miss
  // -------------------------------------------------------------------------

  it('should return null for missing procedure (found=false) and cache it', async () => {
    mockGetRoutineParams().mockResolvedValue(notFoundResponse())

    const entry = await getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'missing_proc',
      routineType: 'procedure',
    })
    expect(entry).toBeNull()

    // Should BE cached as a permanent miss — no second IPC call
    const entry2 = await getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'missing_proc',
      routineType: 'procedure',
    })
    expect(entry2).toBeNull()
    expect(mockGetRoutineParams().mock.calls).toEqual([MISSING_PROC_REQUEST])
  })

  it('getCachedRoutineParameters returns null (not undefined) for found=false', async () => {
    mockGetRoutineParams().mockResolvedValue(notFoundResponse())
    await getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'gone',
      routineType: 'function',
    })

    const cached = getCachedRoutineParameters('conn1', 'mydb', 'gone')
    // null means "confirmed not found", undefined means "never fetched"
    expect(cached).toBeNull()
  })

  // -------------------------------------------------------------------------
  // Fix 3 — stale pendingFetches reference after invalidation
  // -------------------------------------------------------------------------

  it('should not break dedup when old fetch finishes after invalidation and new fetch starts', async () => {
    let resolveA!: (value: RoutineParametersWithFoundResponse) => void
    let resolveB!: (value: RoutineParametersWithFoundResponse) => void

    mockGetRoutineParams().mockReturnValueOnce(
      new Promise<RoutineParametersWithFoundResponse>((resolve) => {
        resolveA = resolve
      })
    )

    // Start fetch A
    const promiseA = getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'my_func',
      routineType: 'function',
    })

    // Invalidate while A is in-flight
    invalidateRoutineCache('conn1')

    // Start fetch B (after invalidation)
    mockGetRoutineParams().mockReturnValueOnce(
      new Promise<RoutineParametersWithFoundResponse>((resolve) => {
        resolveB = resolve
      })
    )
    const promiseB = getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'my_func',
      routineType: 'function',
    })

    // Resolve A first — it should be discarded (generation mismatch)
    resolveA(foundResponse(mockFunctionRows))
    const resultA = await promiseA
    expect(resultA).toBeNull()

    // Resolve B — it should succeed
    resolveB(foundResponse(mockFunctionRows))
    const resultB = requireDefined(await promiseB, 'resultB')
    expect(resultB.parameters).toEqual(FUNCTION_ARGUMENT_PARAMETERS)

    // Both IPCs were called
    expect(mockGetRoutineParams().mock.calls).toEqual([MY_FUNC_REQUEST, MY_FUNC_REQUEST])

    // Subsequent call should hit cache (B's result was cached)
    const cached = await getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'my_func',
      routineType: 'function',
    })
    expect(cached).toBe(resultB)
    expect(mockGetRoutineParams().mock.calls).toEqual([MY_FUNC_REQUEST, MY_FUNC_REQUEST])
  })
  it('getCachedRoutineParameters returns entry when cached', async () => {
    mockGetRoutineParams().mockResolvedValue(foundResponse(mockFunctionRows))
    await getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'my_func',
      routineType: 'function',
    })

    const cached = requireDefined(getCachedRoutineParameters('conn1', 'mydb', 'my_func'), 'cached')
    expect(cached.parameters).toEqual(FUNCTION_ARGUMENT_PARAMETERS)
    expect(cached.routineType).toBe('FUNCTION')
  })
  it('getCachedRoutineParameters returns undefined after a failed fetch (errors are not cached)', async () => {
    silenceConsole()
    mockGetRoutineParams().mockRejectedValue(new Error('not found'))

    await getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'missing',
      routineType: 'function',
    })

    const cached = getCachedRoutineParameters('conn1', 'mydb', 'missing')
    expect(cached).toBeUndefined()
  })

  // -------------------------------------------------------------------------
  // Fix 4 — sync getter + routineType union
  // -------------------------------------------------------------------------
})
