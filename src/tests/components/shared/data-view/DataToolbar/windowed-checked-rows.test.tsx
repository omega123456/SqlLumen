import { describe, it, expect, beforeEach, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ID_INT_COLUMNS, flat } from '../../../../helpers/query-test-utils'
import { EXPECTED_WINDOWED_COPY_FETCH_LIMITS } from './DataToolbar.fixtures'
import { expectToast, ipc } from '../../../../ipc-mock'
import { setupTabState, renderToolbar, setUpDataToolbarTest, tabId } from './test-helpers'
import { WINDOWED_COPY_ROW_COUNT } from './test-constants'

const RUNNING_ACTION_DONE_ROWS = 1200
const RUNNING_ACTION_TOTAL_ROWS = 4200
const UPDATED_VIEW_VERSION = 2

beforeEach(() => {
  setUpDataToolbarTest()
})

describe('DataToolbar', () => {
  describe('checked rows over a windowed result', () => {
    it('disables copying and row actions while a row action runs', () => {
      setupTabState(tabId, {
        status: 'success',
        view: {
          rowAction: {
            actionId: 1,
            verb: 'Deleting',
            done: RUNNING_ACTION_DONE_ROWS,
            total: RUNNING_ACTION_TOTAL_ROWS,
            cancellable: false,
            visible: true,
          },
          slot: { totalRows: RUNNING_ACTION_TOTAL_ROWS, columns: ID_INT_COLUMNS },
        },
      })
      renderToolbar()
      expect(screen.getByTestId('result-toolbar')).not.toHaveTextContent('Deleting')
      expect(screen.getByTestId('btn-copy-selected-rows')).toBeDisabled()
      expect(screen.getByTestId('btn-add-row')).toBeDisabled()
    })

    it('copies checked view ranges that span unloaded rows by fetching them first', async () => {
      const user = userEvent.setup()
      const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
      setupTabState(tabId, {
        status: 'success',
        view: {
          slot: {
            columns: ID_INT_COLUMNS,
            viewRowCount: WINDOWED_COPY_ROW_COUNT,
            totalRows: WINDOWED_COPY_ROW_COUNT,
          },
          checked: { ranges: [[0, WINDOWED_COPY_ROW_COUNT]] },
        },
        rows: [[0]],
      })
      ipc.overridePayload('fetch_result_window', (windowRequest) => {
        const offset = Number(windowRequest?.offset)
        const limit = Number(windowRequest?.limit)
        const windowRows = Array.from({ length: limit }, (_, rowIndex) => [offset + rowIndex])
        return {
          offset: offset,
          rows: windowRows,
          baseIndices: windowRows.map((row) => row[0]),
          viewRowCount: WINDOWED_COPY_ROW_COUNT,
          viewVersion: 1,
        }
      })
      renderToolbar()
      await user.click(screen.getByTestId('btn-copy-selected-rows'))
      await waitFor(() => expect(writeText).toHaveBeenCalled())
      const csv = writeText.mock.lastCall?.[0] as string
      expect(csv.split('\r\n').filter(Boolean)).toEqual([
        'id',
        ...Array.from({ length: WINDOWED_COPY_ROW_COUNT }, (_, rowIndex) => String(rowIndex)),
      ])
      const limits = ipc
        .payloads<{ limit: number }>('fetch_result_window')
        .map((payload) => payload.limit)
      expect(limits).toEqual(EXPECTED_WINDOWED_COPY_FETCH_LIMITS)
      writeText.mockRestore()
    })

    it('shows the wireframe 8 toast when checked rows cannot be loaded', async () => {
      const user = userEvent.setup()
      setupTabState(tabId, {
        status: 'success',
        view: {
          slot: {
            columns: ID_INT_COLUMNS,
            viewRowCount: WINDOWED_COPY_ROW_COUNT,
            totalRows: WINDOWED_COPY_ROW_COUNT,
          },
          checked: { ranges: [[0, WINDOWED_COPY_ROW_COUNT]] },
        },
        rows: [],
      })
      ipc.override('fetch_result_window', () => {
        throw new Error('offline')
      })
      renderToolbar()
      await user.click(screen.getByTestId('btn-copy-selected-rows'))
      await expectToast('error', "Couldn't load all selected rows. Nothing was copied. Try again.")
    })

    it('routes results_expired while copying checked rows to the expired block', async () => {
      const user = userEvent.setup()
      setupTabState(tabId, {
        status: 'success',
        view: {
          slot: {
            columns: ID_INT_COLUMNS,
            viewRowCount: WINDOWED_COPY_ROW_COUNT,
            totalRows: WINDOWED_COPY_ROW_COUNT,
          },
          checked: { ranges: [[0, WINDOWED_COPY_ROW_COUNT]] },
        },
        rows: [],
      })
      ipc.override('fetch_result_window', () => {
        throw new Error('results_expired: gone')
      })
      renderToolbar()
      await user.click(screen.getByTestId('btn-copy-selected-rows'))
      await waitFor(() => expect(flat(tabId).view.residency.isExpired).toBe(true))
    })

    it('ignores checked ranges of an older view', () => {
      setupTabState(tabId, {
        status: 'success',
        view: {
          slot: { columns: ID_INT_COLUMNS, viewVersion: UPDATED_VIEW_VERSION },
          checked: { ranges: [[0, 1]], viewVersion: 1 },
        },
        rows: [[1]],
      })
      renderToolbar()
      expect(screen.getByTestId('btn-copy-selected-rows')).toBeDisabled()
    })
  })
})
