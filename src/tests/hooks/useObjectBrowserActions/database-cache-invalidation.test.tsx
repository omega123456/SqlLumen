import { describe, it, expect, beforeEach } from 'vitest'
import { screen, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ipc, expectToast } from '../../ipc-mock'
import { getCachedRoutineParameters } from '../../../components/query-editor/routine-parameter-cache'
import { getCache as getSchemaMetadataCache } from '../../../components/query-editor/schema-metadata-cache'
import { primeOldDbCaches, renderActions, setUpObjectBrowserActionsTest } from './test-helpers'
import { CONN_ID, OLD_DB_NAME, OLD_ROUTINE_NAME } from './test-constants'

beforeEach(() => {
  setUpObjectBrowserActionsTest()
})

describe('useObjectBrowserActions — object editor actions', () => {
  describe('handleDropDatabase — cache invalidation', () => {
    it('invalidates routine and schema metadata caches after successful DB drop', async () => {
      const user = userEvent.setup()
      await primeOldDbCaches()
      const { result } = renderActions()

      act(() => {
        result.onDropDatabase(OLD_DB_NAME)
      })

      const confirmButton = screen.getByRole('button', { name: /Drop database/i })
      await user.click(confirmButton)

      await waitFor(() => {
        expect(ipc.payloads('drop_database')).toContainEqual({
          connectionId: CONN_ID,
          name: OLD_DB_NAME,
        })
      })

      expect(getCachedRoutineParameters(CONN_ID, OLD_DB_NAME, OLD_ROUTINE_NAME)).toBeUndefined()
      expect(getSchemaMetadataCache(CONN_ID).databases).toEqual([])
      await expectToast('success', 'Database dropped')
    })

    it('does NOT invalidate caches when DB drop fails', async () => {
      const user = userEvent.setup()
      ipc.override('drop_database', () => {
        throw new Error('Permission denied')
      })
      await primeOldDbCaches()

      const { result } = renderActions()

      act(() => {
        result.onDropDatabase(OLD_DB_NAME)
      })

      const confirmButton = screen.getByRole('button', { name: /Drop database/i })
      await user.click(confirmButton)

      await expectToast('error', 'Failed to drop database')

      expect(getCachedRoutineParameters(CONN_ID, OLD_DB_NAME, OLD_ROUTINE_NAME)).not.toBeUndefined()
      expect(getSchemaMetadataCache(CONN_ID).databases).toContain(OLD_DB_NAME)
    })
  })

  describe('handleRenameDatabase — cache invalidation', () => {
    it('invalidates routine and schema metadata caches after successful DB rename', async () => {
      const user = userEvent.setup()
      await primeOldDbCaches()
      const { result } = renderActions()

      act(() => {
        result.onRenameDatabase(OLD_DB_NAME)
      })

      // Type a new name in the rename input
      const input = screen.getByTestId('rename-name-input')
      await user.clear(input)
      await user.type(input, 'new_db')

      const confirmButton = screen.getByTestId('rename-confirm-button')
      await user.click(confirmButton)

      await waitFor(() => {
        expect(ipc.payloads('rename_database')).toContainEqual({
          connectionId: CONN_ID,
          oldName: OLD_DB_NAME,
          newName: 'new_db',
        })
      })

      expect(getCachedRoutineParameters(CONN_ID, OLD_DB_NAME, OLD_ROUTINE_NAME)).toBeUndefined()
      expect(getSchemaMetadataCache(CONN_ID).databases).toEqual([])
      await expectToast('success', 'Database renamed')
    })

    it('does NOT invalidate caches when DB rename fails', async () => {
      const user = userEvent.setup()
      ipc.override('rename_database', () => {
        throw new Error('Access denied')
      })
      await primeOldDbCaches()

      const { result } = renderActions()

      act(() => {
        result.onRenameDatabase(OLD_DB_NAME)
      })

      const input = screen.getByTestId('rename-name-input')
      await user.clear(input)
      await user.type(input, 'new_db')

      const confirmButton = screen.getByTestId('rename-confirm-button')
      await user.click(confirmButton)

      await expectToast('error', 'Failed to rename database')

      expect(getCachedRoutineParameters(CONN_ID, OLD_DB_NAME, OLD_ROUTINE_NAME)).not.toBeUndefined()
      expect(getSchemaMetadataCache(CONN_ID).databases).toContain(OLD_DB_NAME)
    })
  })
})
