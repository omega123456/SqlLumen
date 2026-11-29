import { describe, it, expect, beforeEach } from 'vitest'
import {
  getRoutineParameters,
  invalidateRoutineCache,
} from '../../../../components/query-editor/routine-parameter-cache'
import type { RoutineParametersWithFoundResponse } from '../../../../lib/object-editor-commands'
import { requireDefined } from '../../../helpers/assertion-utils'
import { silenceConsole } from '../../../helpers/console-test-utils'
import {
  CONN2_MY_PROC_REQUEST,
  FUNCTION_ARGUMENT_PARAMETERS,
  MY_FUNC_REQUEST,
} from './routine-parameter-cache.fixtures'
import {
  foundResponse,
  setUpRoutineParameterCacheTest,
  mockGetRoutineParams,
  mockFunctionRows,
  mockProcedureRows,
} from './test-helpers'

beforeEach(() => {
  setUpRoutineParameterCacheTest()
})

describe('routine-parameter-cache', () => {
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
})
