import { describe, it, expect, beforeEach } from 'vitest'
import { useImportDialogStore } from '../../stores/import-dialog-store'
import { TEST_CONNECTION_ID } from '../helpers/test-constants'

beforeEach(() => {
  useImportDialogStore.setState({ request: null })
})

describe('import-dialog-store', () => {
  it('starts with null request', () => {
    expect(useImportDialogStore.getState().request).toBeNull()
  })

  it('openImportDialog sets request with connectionId and filePath', () => {
    useImportDialogStore.getState().openImportDialog(TEST_CONNECTION_ID, '/tmp/import.sql')

    const state = useImportDialogStore.getState()
    expect(state.request).toEqual({
      connectionId: TEST_CONNECTION_ID,
      filePath: '/tmp/import.sql',
    })
  })

  it('closeImportDialog clears the request', () => {
    useImportDialogStore.getState().openImportDialog(TEST_CONNECTION_ID, '/tmp/import.sql')
    expect(useImportDialogStore.getState().request).not.toBeNull()

    useImportDialogStore.getState().closeImportDialog()
    expect(useImportDialogStore.getState().request).toBeNull()
  })
})
