import { resultWith } from '../../../helpers/query-store-fixtures'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ExportDialog from '../../../../components/dialogs/ExportDialog'
import { useQueryStore } from '../../../../stores/query-store'
import { ipc } from '../../../ipc-mock'
import { makeTabState } from '../../../helpers/query-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import {
  EXPORT_CSV_PATH,
  EXPORT_SQL_PATH,
  IPC_WAIT_TIMEOUT_MS,
  EXPORT_TEST_TIMEOUT_MS,
  setUpExportDialogTest,
  pickExportFormat,
  setExportDestinationPath,
  defaultProps,
} from './test-helpers'
import type { ExportResultsCallPayload } from './test-helpers'

beforeEach(() => {
  setUpExportDialogTest()
})

describe('ExportDialog', () => {
  it(
    'export button calls exportResults IPC with correct options',
    async () => {
      const user = userEvent.setup()
      const onClose = vi.fn()
      render(<ExportDialog {...defaultProps} onClose={onClose} />)

      setExportDestinationPath(EXPORT_CSV_PATH)

      const exportButton = screen.getByTestId('export-submit-button')
      await user.click(exportButton)

      await waitFor(
        () => {
          expect(ipc.payloads<ExportResultsCallPayload>('export_results')).toEqual([
            expect.objectContaining({
              connectionId: TEST_CONNECTION_ID,
              tabId: TEST_TAB_ID,
              options: expect.objectContaining({
                format: 'csv',
                filePath: EXPORT_CSV_PATH,
                includeHeaders: true,
              }),
            }),
          ])
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )

      await waitFor(
        () => {
          expect(onClose).toHaveBeenCalled()
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )
    },
    EXPORT_TEST_TIMEOUT_MS
  )

  it('submits when the dialog form is submitted from the destination field flow', async () => {
    render(<ExportDialog {...defaultProps} />)

    setExportDestinationPath(EXPORT_CSV_PATH)
    fireEvent.submit(screen.getByTestId('export-dialog-panel'))

    await waitFor(() => {
      expect(ipc.payloads<ExportResultsCallPayload>('export_results')).toEqual([
        expect.objectContaining({
          options: expect.objectContaining({ filePath: EXPORT_CSV_PATH }),
        }),
      ])
    })
  })

  it(
    'passes tableName when format is sql-insert',
    async () => {
      const user = userEvent.setup()
      render(<ExportDialog {...defaultProps} />)

      await pickExportFormat(user, 'sql-insert')

      setExportDestinationPath(EXPORT_SQL_PATH)

      await user.click(screen.getByTestId('export-submit-button'))

      await waitFor(
        () => {
          expect(ipc.payloads<ExportResultsCallPayload>('export_results')).toEqual([
            expect.objectContaining({
              options: expect.objectContaining({
                format: 'sql-insert',
                tableName: 'exported_results',
              }),
            }),
          ])
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )
    },
    EXPORT_TEST_TIMEOUT_MS
  )

  it(
    'shows error display when export fails',
    async () => {
      ipc.override('export_results', () => {
        throw new Error('Export failed: disk full')
      })
      const user = userEvent.setup()
      render(<ExportDialog {...defaultProps} />)

      setExportDestinationPath(EXPORT_CSV_PATH)
      await user.click(screen.getByTestId('export-submit-button'))

      await waitFor(
        () => {
          expect(screen.getByTestId('export-error')).toHaveTextContent('Export failed: disk full')
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )
    },
    EXPORT_TEST_TIMEOUT_MS
  )

  it('marks the targeted result expired when export returns results_expired', async () => {
    ipc.override('export_results', () => {
      throw new Error('results_expired: Cached results are no longer available.')
    })
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: makeTabState({
          content: 'SELECT 1; SELECT 2;',
          tabStatus: 'success',
          connectionId: TEST_CONNECTION_ID,
          results: [
            resultWith({
              resultStatus: 'success',
              lastExecutedSql: 'SELECT 1',
              view: { slot: { queryId: 'q-1' } },
            }),
            resultWith({
              resultStatus: 'success',
              lastExecutedSql: 'SELECT 2',
              view: { slot: { queryId: 'q-2' } },
            }),
          ],
        }),
      },
    })
    const user = userEvent.setup()
    render(<ExportDialog {...defaultProps} resultIndex={1} />)

    setExportDestinationPath(EXPORT_CSV_PATH)
    await user.click(screen.getByTestId('export-submit-button'))

    await waitFor(() => {
      expect(useQueryStore.getState().tabs[TEST_TAB_ID]?.results[0]?.view.residency.isExpired).toBe(
        false
      )
      expect(useQueryStore.getState().tabs[TEST_TAB_ID]?.results[1]?.view.residency.isExpired).toBe(
        true
      )
    })
  })

  it(
    'export button is disabled during export (loading state)',
    async () => {
      ipc.override('export_results', () => new Promise(() => {}))
      const user = userEvent.setup()
      render(<ExportDialog {...defaultProps} />)

      setExportDestinationPath(EXPORT_CSV_PATH)
      await user.click(screen.getByTestId('export-submit-button'))

      await waitFor(
        () => {
          const exportButton = screen.getByTestId('export-submit-button')
          expect(exportButton).toBeDisabled()
          expect(exportButton).toHaveTextContent('Exporting...')
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )
    },
    EXPORT_TEST_TIMEOUT_MS
  )

  it(
    'unchecking headers sends includeHeaders: false',
    async () => {
      const user = userEvent.setup()
      render(<ExportDialog {...defaultProps} />)

      await user.click(screen.getByTestId('export-include-headers-checkbox'))

      setExportDestinationPath(EXPORT_CSV_PATH)
      await user.click(screen.getByTestId('export-submit-button'))

      await waitFor(
        () => {
          expect(ipc.payloads<ExportResultsCallPayload>('export_results')).toEqual([
            expect.objectContaining({
              options: expect.objectContaining({ includeHeaders: false }),
            }),
          ])
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )
    },
    EXPORT_TEST_TIMEOUT_MS
  )

  it('browse button calls Tauri save dialog', async () => {
    const user = userEvent.setup()
    render(<ExportDialog {...defaultProps} />)

    await user.click(screen.getByTestId('export-browse-button'))

    await waitFor(() => {
      const input = screen.getByTestId<HTMLInputElement>('export-file-path-input')
      expect(input.value).toBe('/mock/path/export.csv')
    })
  })

  it(
    'onExport callback is called instead of built-in export',
    async () => {
      const user = userEvent.setup()
      const onExport = vi.fn().mockResolvedValue(undefined)
      const onClose = vi.fn()
      render(<ExportDialog {...defaultProps} onClose={onClose} onExport={onExport} />)

      setExportDestinationPath(EXPORT_CSV_PATH)
      await user.click(screen.getByTestId('export-submit-button'))

      await waitFor(
        () => {
          expect(onExport).toHaveBeenCalledWith({
            format: 'csv',
            filePath: EXPORT_CSV_PATH,
            includeHeaders: true,
            tableName: 'exported_results',
          })
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )
      expect(ipc.payloads('export_results')).toEqual([])
      await waitFor(
        () => {
          expect(onClose).toHaveBeenCalled()
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )
    },
    EXPORT_TEST_TIMEOUT_MS
  )

  it(
    'shows error message for non-Error thrown value',
    async () => {
      ipc.override('export_results', () => {
        throw 'string error'
      })
      const user = userEvent.setup()
      render(<ExportDialog {...defaultProps} />)

      setExportDestinationPath(EXPORT_CSV_PATH)
      await user.click(screen.getByTestId('export-submit-button'))

      await waitFor(
        () => {
          expect(screen.getByTestId('export-error')).toHaveTextContent('string error')
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )
    },
    EXPORT_TEST_TIMEOUT_MS
  )

  it('export does nothing when file path is empty', async () => {
    const user = userEvent.setup()
    render(<ExportDialog {...defaultProps} />)

    const exportButton = screen.getByTestId('export-submit-button')
    expect(exportButton).toBeDisabled()
    await user.click(exportButton)

    expect(ipc.payloads('export_results')).toEqual([])
  })

  it(
    'onExport callback error is displayed',
    async () => {
      const user = userEvent.setup()
      const onExport = vi.fn().mockRejectedValue(new Error('Custom export failed'))
      render(<ExportDialog {...defaultProps} onExport={onExport} />)

      setExportDestinationPath(EXPORT_CSV_PATH)
      await user.click(screen.getByTestId('export-submit-button'))

      await waitFor(
        () => {
          expect(screen.getByTestId('export-error')).toHaveTextContent('Custom export failed')
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )
    },
    EXPORT_TEST_TIMEOUT_MS
  )

  it(
    'never passes rowIndices: the backend exports the current view',
    async () => {
      const user = userEvent.setup()
      render(<ExportDialog {...defaultProps} />)

      setExportDestinationPath(EXPORT_CSV_PATH)
      await user.click(screen.getByTestId('export-submit-button'))

      await waitFor(
        () => {
          const exportCalls = ipc.payloads<ExportResultsCallPayload>('export_results')
          expect(exportCalls).toEqual([
            expect.objectContaining({
              options: expect.objectContaining({ format: 'csv' }),
            }),
          ])
          expect('rowIndices' in exportCalls[0]).toBe(false)
        },
        { timeout: IPC_WAIT_TIMEOUT_MS }
      )
    },
    EXPORT_TEST_TIMEOUT_MS
  )
})
