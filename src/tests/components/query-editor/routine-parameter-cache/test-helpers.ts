import { vi } from 'vitest'
import { _clearAllRoutineCaches } from '../../../../components/query-editor/routine-parameter-cache'
import type { RoutineParameter } from '../../../../types/schema'
import type { RoutineParametersWithFoundResponse } from '../../../../lib/object-editor-commands'
import * as ObjectEditorCommandsModule from '../../../../lib/object-editor-commands'
import * as AppLogCommandsModule from '../../../../lib/app-log-commands'
import { spiedFn } from '../../../helpers/monaco-fakes'
import {
  FUNCTION_PARAMETER_ROWS,
  PROCEDURE_PARAMETER_ROWS,
} from './routine-parameter-cache.fixtures'

/** Helper to wrap parameters in the { parameters, found } response shape. */
export function foundResponse(parameters: RoutineParameter[]): RoutineParametersWithFoundResponse {
  return { parameters: parameters, found: true }
}

export function notFoundResponse(): RoutineParametersWithFoundResponse {
  return { parameters: [], found: false }
}

export function setUpRoutineParameterCacheTest(): void {
  _clearAllRoutineCaches()
  vi.spyOn(ObjectEditorCommandsModule, 'getRoutineParametersWithReturnType')
    .mockReset()
    .mockResolvedValue(foundResponse([]))
  vi.spyOn(AppLogCommandsModule, 'logFrontend')
    .mockReset()
    .mockImplementation(() => {})
}

export function mockGetRoutineParams() {
  return spiedFn(ObjectEditorCommandsModule, 'getRoutineParametersWithReturnType')
}

export const mockFunctionRows = FUNCTION_PARAMETER_ROWS
export const mockProcedureRows = PROCEDURE_PARAMETER_ROWS
