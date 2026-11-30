import { describe, it, expect, beforeEach } from 'vitest'
import {
  getRoutineParameters,
  getCachedRoutineParameters,
  invalidateRoutineCache,
} from '../../../../components/query-editor/routine-parameter-cache'
import type { RoutineParametersWithFoundResponse } from '../../../../lib/object-editor-commands'
import { createDeferred, requireDefined } from '../../../helpers/assertion-utils'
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

  it('should return null for missing procedure (found=false) and cache it', async () => {
    mockGetRoutineParams().mockResolvedValue(notFoundResponse())

    const entry = await getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'missing_proc',
      routineType: 'procedure',
    })
    expect(entry).toBeNull()

    const entry2 = await getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'missing_proc',
      routineType: 'procedure',
    })
    expect(entry2).toBeNull()
    expect(mockGetRoutineParams().mock.calls).toEqual([MISSING_PROC_REQUEST])
  })

  it('getCachedRoutineParameters returns null (confirmed not found), not undefined (never fetched), for found=false', async () => {
    mockGetRoutineParams().mockResolvedValue(notFoundResponse())
    await getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'gone',
      routineType: 'function',
    })

    const cached = getCachedRoutineParameters('conn1', 'mydb', 'gone')
    expect(cached).toBeNull()
  })

  it('should not break dedup when old fetch finishes after invalidation and new fetch starts', async () => {
    const pendingStaleFetch = createDeferred<RoutineParametersWithFoundResponse>()
    const pendingFreshFetch = createDeferred<RoutineParametersWithFoundResponse>()
    mockGetRoutineParams().mockReturnValueOnce(pendingStaleFetch.promise)

    const staleFetch = getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'my_func',
      routineType: 'function',
    })

    invalidateRoutineCache('conn1')

    mockGetRoutineParams().mockReturnValueOnce(pendingFreshFetch.promise)
    const freshFetch = getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'my_func',
      routineType: 'function',
    })

    pendingStaleFetch.resolve(foundResponse(mockFunctionRows))
    const staleResult = await staleFetch
    expect(staleResult).toBeNull()

    pendingFreshFetch.resolve(foundResponse(mockFunctionRows))
    const freshResult = requireDefined(await freshFetch, 'freshResult')
    expect(freshResult.parameters).toEqual(FUNCTION_ARGUMENT_PARAMETERS)

    expect(mockGetRoutineParams().mock.calls).toEqual([MY_FUNC_REQUEST, MY_FUNC_REQUEST])

    const cached = await getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'my_func',
      routineType: 'function',
    })
    expect(cached).toBe(freshResult)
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
