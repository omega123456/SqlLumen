import { describe, it, expect, beforeEach } from 'vitest'
import { act } from '@testing-library/react'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { ipc, expectToast } from '../../ipc-mock'
import { useQueryStore } from '../../../stores/query-store'
import { TEST_DATABASE } from '../../helpers/test-constants'
import { renderActions, setUpObjectBrowserActionsTest } from './test-helpers'
import { CONN_ID } from './test-constants'

const SECOND_PARAMETER_POSITION = 2

beforeEach(() => {
  setUpObjectBrowserActionsTest()
})

describe('useObjectBrowserActions — object editor actions', () => {
  describe('handleExecuteRoutine', () => {
    it('calls getRoutineParameters, builds template, opens query tab for procedure', async () => {
      ipc.override('get_routine_parameters', () => [
        { name: 'p_id', dataType: 'INT', mode: 'IN', ordinalPosition: 1 },
        {
          name: 'p_result',
          dataType: 'VARCHAR(255)',
          mode: 'OUT',
          ordinalPosition: SECOND_PARAMETER_POSITION,
        },
      ])

      const { result } = renderActions()

      await act(async () => {
        result.onExecuteRoutine(TEST_DATABASE, 'my_proc', 'procedure')
      })

      expect(ipc.payloads('get_routine_parameters')).toContainEqual({
        connectionId: CONN_ID,
        database: TEST_DATABASE,
        routineName: 'my_proc',
        routineType: 'procedure',
      })

      const state = useWorkspaceStore.getState()
      const tabs = state.tabsByConnection[CONN_ID]
      expect(tabs).toEqual([
        expect.objectContaining({
          type: 'query-editor',
          label: 'Execute: my_proc',
        }),
      ])

      const tabId = tabs[0].id
      const queryState = useQueryStore.getState().tabs[tabId]
      expect(queryState).toBeDefined()
      expect(queryState.content).toContain('CALL `testdb`.`my_proc`(')
      expect(queryState.content).toContain('/* IN p_id int */ NULL')
      expect(queryState.content).toContain('/* OUT p_result varchar(255) */ @p_result')
    })

    it('builds SELECT template for function', async () => {
      ipc.override('get_routine_parameters', () => [
        { name: 'p_input', dataType: 'VARCHAR(100)', mode: '', ordinalPosition: 1 },
      ])

      const { result } = renderActions()

      await act(async () => {
        result.onExecuteRoutine(TEST_DATABASE, 'my_func', 'function')
      })

      expect(ipc.payloads('get_routine_parameters')).toContainEqual({
        connectionId: CONN_ID,
        database: TEST_DATABASE,
        routineName: 'my_func',
        routineType: 'function',
      })

      const state = useWorkspaceStore.getState()
      const tabs = state.tabsByConnection[CONN_ID]
      expect(tabs).toEqual([expect.objectContaining({ label: 'Execute: my_func' })])

      const tabId = tabs[0].id
      const queryState = useQueryStore.getState().tabs[tabId]
      expect(queryState.content).toContain('SELECT `testdb`.`my_func`(')
      expect(queryState.content).toContain('/* p_input varchar(100) */ NULL')
    })

    it('shows warning toast and opens simple template when getRoutineParameters fails', async () => {
      ipc.override('get_routine_parameters', () => {
        throw new Error('Connection lost')
      })

      const { result } = renderActions()

      await act(async () => {
        result.onExecuteRoutine(TEST_DATABASE, 'broken_proc', 'procedure')
      })

      const state = useWorkspaceStore.getState()
      const tabs = state.tabsByConnection[CONN_ID]
      expect(tabs).toEqual([expect.objectContaining({ label: 'Execute: broken_proc' })])

      const tabId = tabs[0].id
      const queryState = useQueryStore.getState().tabs[tabId]
      expect(queryState.content).toContain(
        'CALL `testdb`.`broken_proc`( /* Add parameters here */ );'
      )

      await expectToast('warning', 'Could not load parameters')
    })

    it('shows SELECT fallback template for function when IPC fails', async () => {
      ipc.override('get_routine_parameters', () => {
        throw new Error('Timeout')
      })

      const { result } = renderActions()

      await act(async () => {
        result.onExecuteRoutine(TEST_DATABASE, 'broken_func', 'function')
      })

      const state = useWorkspaceStore.getState()
      const tabs = state.tabsByConnection[CONN_ID]
      const tabId = tabs[0].id
      const queryState = useQueryStore.getState().tabs[tabId]
      expect(queryState.content).toContain(
        'SELECT `testdb`.`broken_func`( /* Add parameters here */ );'
      )
    })

    it('opens query tab with no-params template for procedure with empty params', async () => {
      ipc.override('get_routine_parameters', () => [])

      const { result } = renderActions()

      await act(async () => {
        result.onExecuteRoutine(TEST_DATABASE, 'simple_proc', 'procedure')
      })

      const state = useWorkspaceStore.getState()
      const tabs = state.tabsByConnection[CONN_ID]
      const tabId = tabs[0].id
      const queryState = useQueryStore.getState().tabs[tabId]
      expect(queryState.content).toBe('CALL `testdb`.`simple_proc`();')
    })
  })
})
