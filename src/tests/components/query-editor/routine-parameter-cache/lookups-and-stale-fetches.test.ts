import { describe, it, expect, beforeEach } from 'vitest'
import {
  getRoutineParameters,
  getCachedRoutineParameters,
  invalidateRoutineCache,
} from '../../../../components/query-editor/routine-parameter-cache'
import type { RoutineParametersWithFoundResponse } from '../../../../lib/object-editor-commands'
import { requireDefined } from '../../../helpers/assertion-utils'
import { silenceConsole } from '../../../helpers/console-test-utils'
import {
  FUNCTION_ARGUMENT_PARAMETERS,
  MISSING_PROC_REQUEST,
  MY_FUNC_REQUEST,
  NONEXISTENT_FUNC_REQUEST,
} from './routine-parameter-cache.fixtures'
import {
  foundResponse,
  notFoundResponse,
  setUpRoutineParameterCacheTest,
  mockGetRoutineParams,
  mockFunctionRows,
} from './test-helpers'

beforeEach(() => {
  setUpRoutineParameterCacheTest()
})

describe('routine-parameter-cache', () => {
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
})
