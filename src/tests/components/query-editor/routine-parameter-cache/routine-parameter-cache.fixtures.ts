import type { RoutineParameter } from '../../../../types/schema'

export const FUNCTION_PARAMETER_ROWS: RoutineParameter[] = [
  { name: '', dataType: 'int', mode: '', ordinalPosition: 0 },
  { name: 'p_id', dataType: 'int', mode: 'IN', ordinalPosition: 1 },
  { name: 'p_name', dataType: 'varchar(255)', mode: 'IN', ordinalPosition: 2 },
]

export const PROCEDURE_PARAMETER_ROWS: RoutineParameter[] = [
  { name: 'p_id', dataType: 'int', mode: 'IN', ordinalPosition: 1 },
  { name: 'p_result', dataType: 'varchar(255)', mode: 'OUT', ordinalPosition: 2 },
]

export const FUNCTION_ARGUMENT_PARAMETERS: RoutineParameter[] = FUNCTION_PARAMETER_ROWS.slice(1)

export const MY_FUNC_REQUEST = [
  { connectionId: 'conn1', database: 'mydb', routineName: 'my_func', routineType: 'FUNCTION' },
]
export const CONN2_MY_PROC_REQUEST = [
  { connectionId: 'conn2', database: 'mydb', routineName: 'my_proc', routineType: 'PROCEDURE' },
]
export const NONEXISTENT_FUNC_REQUEST = [
  { connectionId: 'conn1', database: 'mydb', routineName: 'nonexistent', routineType: 'FUNCTION' },
]
export const MISSING_PROC_REQUEST = [
  {
    connectionId: 'conn1',
    database: 'mydb',
    routineName: 'missing_proc',
    routineType: 'PROCEDURE',
  },
]
