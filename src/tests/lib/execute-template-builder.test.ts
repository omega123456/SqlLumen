import { describe, it, expect } from 'vitest'
import { buildExecuteTemplate } from '../../lib/execute-template-builder'
import { MIXED_MODE_PARAMETERS } from './execute-template-builder.fixtures'

describe('buildExecuteTemplate', () => {
  it('builds CALL template for procedure with IN, OUT, INOUT parameters', () => {
    const result = buildExecuteTemplate({
      databaseName: 'mydb',
      routineName: 'my_proc',
      routineType: 'procedure',
      parameters: MIXED_MODE_PARAMETERS,
    })

    expect(result).toBe(
      'CALL `mydb`.`my_proc`(\n' +
        '  /* IN p_id int */ NULL,\n' +
        '  /* IN p_name varchar(255) */ NULL,\n' +
        '  /* OUT p_count int */ @p_count,\n' +
        '  /* INOUT p_total decimal(10,2) */ @p_total\n' +
        ');'
    )
  })

  it('builds CALL template for procedure with no parameters', () => {
    const result = buildExecuteTemplate({
      databaseName: 'mydb',
      routineName: 'no_params',
      routineType: 'procedure',
      parameters: [],
    })

    expect(result).toBe('CALL `mydb`.`no_params`();')
  })
})
