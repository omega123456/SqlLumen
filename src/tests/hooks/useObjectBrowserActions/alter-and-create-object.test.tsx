import { describe, it, expect, beforeEach } from 'vitest'
import { act } from '@testing-library/react'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import type { EditableObjectType } from '../../../types/schema'
import { TEST_DATABASE } from '../../helpers/test-constants'
import { renderActions, setUpObjectBrowserActionsTest } from './test-helpers'
import { CONN_ID } from './test-constants'

beforeEach(() => {
  setUpObjectBrowserActionsTest()
})

describe('useObjectBrowserActions — object editor actions', () => {
  describe('handleAlterObject', () => {
    it('opens object-editor tab in alter mode for view', () => {
      const { result } = renderActions()

      act(() => {
        result.onAlterObject(TEST_DATABASE, 'my_view', 'view')
      })

      const state = useWorkspaceStore.getState()
      const tabs = state.tabsByConnection[CONN_ID]
      expect(tabs).toEqual([
        expect.objectContaining({
          type: 'object-editor',
          connectionId: CONN_ID,
          databaseName: TEST_DATABASE,
          objectName: 'my_view',
          objectType: 'view',
          mode: 'alter',
        }),
      ])
    })

    it('opens object-editor tab in alter mode for procedure', () => {
      const { result } = renderActions()

      act(() => {
        result.onAlterObject(TEST_DATABASE, 'sp_test', 'procedure')
      })

      const tabs = useWorkspaceStore.getState().tabsByConnection[CONN_ID]
      expect(tabs).toEqual([
        expect.objectContaining({
          type: 'object-editor',
          objectType: 'procedure',
          objectName: 'sp_test',
          mode: 'alter',
          label: 'Procedure: sp_test',
        }),
      ])
    })

    it('opens object-editor tab in alter mode for function', () => {
      const { result } = renderActions()

      act(() => {
        result.onAlterObject(TEST_DATABASE, 'calc_total', 'function')
      })

      const tabs = useWorkspaceStore.getState().tabsByConnection[CONN_ID]
      expect(tabs).toEqual([
        expect.objectContaining({
          type: 'object-editor',
          objectType: 'function',
          objectName: 'calc_total',
          mode: 'alter',
          label: 'Function: calc_total',
        }),
      ])
    })

    it('opens object-editor tab in alter mode for trigger', () => {
      const { result } = renderActions()

      act(() => {
        result.onAlterObject(TEST_DATABASE, 'before_insert', 'trigger')
      })

      const tabs = useWorkspaceStore.getState().tabsByConnection[CONN_ID]
      expect(tabs).toEqual([
        expect.objectContaining({
          type: 'object-editor',
          objectType: 'trigger',
          objectName: 'before_insert',
          mode: 'alter',
          label: 'Trigger: before_insert',
        }),
      ])
    })

    it('opens object-editor tab in alter mode for event', () => {
      const { result } = renderActions()

      act(() => {
        result.onAlterObject(TEST_DATABASE, 'cleanup_job', 'event')
      })

      const tabs = useWorkspaceStore.getState().tabsByConnection[CONN_ID]
      expect(tabs).toEqual([
        expect.objectContaining({
          type: 'object-editor',
          objectType: 'event',
          objectName: 'cleanup_job',
          mode: 'alter',
          label: 'Event: cleanup_job',
        }),
      ])
    })
  })

  describe('handleCreateObject', () => {
    const cases: Array<{ objectType: EditableObjectType; placeholder: string; label: string }> = [
      { objectType: 'procedure', placeholder: 'new_procedure', label: 'New procedure' },
      { objectType: 'function', placeholder: 'new_function', label: 'New function' },
      { objectType: 'trigger', placeholder: 'new_trigger', label: 'New trigger' },
      { objectType: 'event', placeholder: 'new_event', label: 'New event' },
      { objectType: 'view', placeholder: 'new_view', label: 'New view' },
    ]

    for (const { objectType, placeholder, label } of cases) {
      it(`opens object-editor tab in create mode for ${objectType}`, () => {
        const { result } = renderActions()

        act(() => {
          result.onCreateObject(TEST_DATABASE, objectType)
        })

        const tabs = useWorkspaceStore.getState().tabsByConnection[CONN_ID]
        expect(tabs).toEqual([
          expect.objectContaining({
            type: 'object-editor',
            connectionId: CONN_ID,
            databaseName: TEST_DATABASE,
            objectName: placeholder,
            objectType: objectType,
            mode: 'create',
            label: label,
          }),
        ])
      })
    }
  })
})
