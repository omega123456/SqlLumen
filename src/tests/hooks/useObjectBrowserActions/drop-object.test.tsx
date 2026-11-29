import { describe, it, expect, beforeEach, vi } from 'vitest'
import { screen, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { useSchemaStore } from '../../../stores/schema-store'
import { ipc, expectToast } from '../../ipc-mock'
import type { EditableObjectType } from '../../../types/schema'
import { TEST_DATABASE } from '../../helpers/test-constants'
import { renderActions, setUpObjectBrowserActionsTest } from './test-helpers'
import { CONN_ID } from './test-constants'

beforeEach(() => {
  setUpObjectBrowserActionsTest()
})

describe('useObjectBrowserActions — object editor actions', () => {
  describe('handleDropObject', () => {
    it('sets drop confirm state', () => {
      const { result } = renderActions()

      act(() => {
        result.onDropObject(TEST_DATABASE, 'my_view', 'view')
      })

      expect(screen.getByText(/Are you sure you want to drop/)).toBeInTheDocument()
      expect(screen.getByText("'my_view'")).toBeInTheDocument()
      expect(screen.getByText("'testdb'")).toBeInTheDocument()
    })

    it('shows confirmation dialog with correct title for procedure', () => {
      const { result } = renderActions()

      act(() => {
        result.onDropObject(TEST_DATABASE, 'sp_test', 'procedure')
      })

      expect(screen.getByRole('heading', { name: 'Drop Procedure' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Drop Procedure' })).toBeInTheDocument()
      expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
    })

    it('calls dropObject IPC on confirm, closes tabs, refreshes schema, shows toast', async () => {
      const user = userEvent.setup()
      const closeTabsByObject = vi.fn()
      useWorkspaceStore.setState({ closeTabsByObject })

      const { result } = renderActions()

      act(() => {
        result.onDropObject(TEST_DATABASE, 'my_view', 'view')
      })

      // Confirm the drop
      const confirmButton = screen.getByRole('button', { name: /Drop view/i })
      await user.click(confirmButton)

      await waitFor(() => {
        expect(ipc.payloads('drop_object')).toContainEqual({
          connectionId: CONN_ID,
          database: TEST_DATABASE,
          objectName: 'my_view',
          objectType: 'view',
        })
      })

      expect(closeTabsByObject).toHaveBeenCalledWith(CONN_ID, {
        databaseName: TEST_DATABASE,
        objectName: 'my_view',
        objectType: 'view',
      })

      const refreshCategory = useSchemaStore.getState().refreshCategory
      expect(refreshCategory).toHaveBeenCalledWith(CONN_ID, TEST_DATABASE, 'view')

      await expectToast('success', 'View dropped')
    })

    it('shows error toast on failure', async () => {
      const user = userEvent.setup()
      ipc.override('drop_object', () => {
        throw new Error('Permission denied')
      })

      const { result } = renderActions()

      act(() => {
        result.onDropObject(TEST_DATABASE, 'sp_test', 'procedure')
      })

      const confirmButton = screen.getByRole('button', { name: /Drop Procedure/i })
      await user.click(confirmButton)

      await expectToast('error', 'Permission denied')
    })

    it('falls back to refreshDatabase when refreshCategory fails', async () => {
      const user = userEvent.setup()
      const refreshCategory = vi.fn().mockRejectedValue(new Error('Category not found'))
      const refreshDatabase = vi.fn().mockResolvedValue(undefined)
      useSchemaStore.setState({ refreshCategory, refreshDatabase })

      const { result } = renderActions()

      act(() => {
        result.onDropObject(TEST_DATABASE, 'my_trigger', 'trigger')
      })

      const confirmButton = screen.getByRole('button', { name: /Drop Trigger/i })
      await user.click(confirmButton)

      await waitFor(() => {
        expect(refreshDatabase).toHaveBeenCalledWith(CONN_ID, TEST_DATABASE)
      })
    })

    it('works for all 5 object types', () => {
      const types: EditableObjectType[] = ['view', 'procedure', 'function', 'trigger', 'event']
      const typeLabels: Record<EditableObjectType, string> = {
        view: 'View',
        procedure: 'Procedure',
        function: 'Function',
        trigger: 'Trigger',
        event: 'Event',
      }

      for (const objectType of types) {
        const { result } = renderActions()

        act(() => {
          result.onDropObject(TEST_DATABASE, `test_${objectType}`, objectType)
        })

        const label = `Drop ${typeLabels[objectType]}`
        expect(screen.getByRole('heading', { name: label })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: label })).toBeInTheDocument()

        // Cancel the dialog for cleanup
        act(() => {
          screen.getByTestId('confirm-cancel-button').click()
        })
      }
    })
  })
})
