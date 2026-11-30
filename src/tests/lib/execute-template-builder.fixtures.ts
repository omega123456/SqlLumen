import type { RoutineParameter } from '../../types/schema'

export const MIXED_MODE_PARAMETERS: RoutineParameter[] = [
  { name: 'p_id', dataType: 'INT', mode: 'IN', ordinalPosition: 1 },
  { name: 'p_name', dataType: 'VARCHAR(255)', mode: 'IN', ordinalPosition: 2 },
  { name: 'p_count', dataType: 'INT', mode: 'OUT', ordinalPosition: 3 },
  { name: 'p_total', dataType: 'DECIMAL(10,2)', mode: 'INOUT', ordinalPosition: 4 },
]
