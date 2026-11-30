import { describe, it, expect, beforeEach } from 'vitest'
import {
  getRoutineParameters,
  invalidateRoutineCache,
} from '../../../../components/query-editor/routine-parameter-cache'
import type { RoutineParametersWithFoundResponse } from '../../../../lib/object-editor-commands'
import { createDeferred, requireDefined } from '../../../helpers/assertion-utils'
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
    const pendingLookup = createDeferred<RoutineParametersWithFoundResponse>()
    mockGetRoutineParams().mockReturnValue(pendingLookup.promise)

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

    pendingLookup.resolve(foundResponse(mockFunctionRows))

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

    mockGetRoutineParams().mockRejectedValueOnce(new Error('Connection refused'))
    const failedAttemptEntry = await getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'my_func',
      routineType: 'function',
    })
    expect(failedAttemptEntry).toBeNull()
    expect(mockGetRoutineParams().mock.calls).toEqual([MY_FUNC_REQUEST])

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
    const pendingLookup = createDeferred<RoutineParametersWithFoundResponse>()
    mockGetRoutineParams().mockReturnValue(pendingLookup.promise)

    const fetchPromise = getRoutineParameters({
      connectionId: 'conn1',
      database: 'mydb',
      routineName: 'my_func',
      routineType: 'function',
    })

    invalidateRoutineCache('conn1')

    pendingLookup.resolve(foundResponse(mockFunctionRows))

    const result = await fetchPromise
    expect(result).toBeNull()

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

  it('should not discard a valid conn2 fetch when conn1 is invalidated concurrently', async () => {
    const pendingInvalidatedConnection = createDeferred<RoutineParametersWithFoundResponse>()
    const pendingUnaffectedConnection = createDeferred<RoutineParametersWithFoundResponse>()
    mockGetRoutineParams()
      .mockReturnValueOnce(pendingInvalidatedConnection.promise)
      .mockReturnValueOnce(pendingUnaffectedConnection.promise)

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

    invalidateRoutineCache('conn1')

    pendingInvalidatedConnection.resolve(foundResponse(mockFunctionRows))
    pendingUnaffectedConnection.resolve(foundResponse(mockFunctionRows))

    const invalidatedConnectionResult = await invalidatedConnectionFetch
    const unaffectedConnectionResult = requireDefined(
      await unaffectedConnectionFetch,
      'unaffectedConnectionResult'
    )

    expect(invalidatedConnectionResult).toBeNull()

    expect(unaffectedConnectionResult.parameters).toEqual(FUNCTION_ARGUMENT_PARAMETERS)
    expect(unaffectedConnectionResult.returnType).toBe('int')
  })
})
