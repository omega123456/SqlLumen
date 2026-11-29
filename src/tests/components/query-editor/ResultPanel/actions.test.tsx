import type { ComponentProps } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ResultPanel } from '../../../../components/query-editor/ResultPanel'
import { useQueryStore, querySurfaceRef } from '../../../../stores/query-store'
import { overrideQueryResultCommands, resultWith } from '../../../helpers/query-store-fixtures'
import {
  ID_INT_COLUMNS,
  makeTabState,
  withRows,
  mergedTabStateOverrides,
  type MakeTabStateOverrides,
} from '../../../helpers/query-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import * as ResultSubTabsModule from '../../../../components/query-editor/ResultSubTabs'
import * as DataToolbarModule from '../../../../components/shared/data-view/DataToolbar'
import type { DataViewSource } from '../../../../components/shared/data-view/data-view-source'
import * as DataGridViewModule from '../../../../components/shared/data-view/DataGridView'
import * as DataFormViewModule from '../../../../components/shared/data-view/DataFormView'
import * as DataTextViewModule from '../../../../components/shared/data-view/DataTextView'
import * as ExportDialogModule from '../../../../components/dialogs/ExportDialog'

type ExportDialogProps = ComponentProps<typeof ExportDialogModule.default>

const EXPORT_BYTES_WRITTEN = 1024
const SAMPLE_ROW_COUNT = 2
const ALICE_ROLE_ID = 5
const BOB_USER_ID = 2
const BOB_ROLE_ID = 6
const DML_AFFECTED_ROWS = 3

let capturedExportDialogProps: Partial<ExportDialogProps> = {}

beforeEach(() => {
  vi.clearAllMocks()
  capturedExportDialogProps = {}
  useQueryStore.setState({ tabs: {} })

  overrideQueryResultCommands({
    export_results: () => ({ bytesWritten: EXPORT_BYTES_WRITTEN, rowsExported: SAMPLE_ROW_COUNT }),
  })

  vi.spyOn(ResultSubTabsModule, 'ResultSubTabs').mockImplementation(
    ({ tabId }: { tabId: string }) => <div data-testid="result-subtabs">{tabId}</div>
  )

  vi.spyOn(DataToolbarModule, 'DataToolbar').mockImplementation(() => (
    <div data-testid="result-toolbar" />
  ))

  vi.spyOn(DataGridViewModule.DataGridView, 'type').mockImplementation(() => (
    <div data-testid="result-grid-view" />
  ))

  vi.spyOn(DataFormViewModule, 'DataFormView').mockImplementation(() => (
    <div data-testid="result-form-view">Form View</div>
  ))

  vi.spyOn(DataTextViewModule, 'DataTextView').mockImplementation(
    ({ source }: { source: DataViewSource }) => (
      <div data-testid="result-text-view">{source.ref.tabId}</div>
    )
  )

  vi.spyOn(ExportDialogModule, 'default').mockImplementation((props: ExportDialogProps) => {
    capturedExportDialogProps = props
    return (
      <button data-testid="export-dialog-close" onClick={props.onClose}>
        Close Export
      </button>
    )
  })
})

function renderPanel(overrides: MakeTabStateOverrides = {}) {
  useQueryStore.setState({
    tabs: {
      [TEST_TAB_ID]: makeTabState(
        mergedTabStateOverrides(
          {
            status: 'success',
            connectionId: TEST_CONNECTION_ID,
            view: {
              slot: {
                columns: [
                  { name: 'id', dataType: 'INT' },
                  { name: 'role_id', dataType: 'INT' },
                  { name: 'name', dataType: 'VARCHAR' },
                ],
                totalRows: SAMPLE_ROW_COUNT,
                queryId: 'q1',
              },
              selection: { rowIndex: 0 },
            },
            rows: [
              [1, ALICE_ROLE_ID, 'Alice'],
              [BOB_USER_ID, BOB_ROLE_ID, 'Bob'],
            ],
          },
          overrides
        )
      ),
    },
  })

  return render(<ResultPanel tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
}

describe('ResultPanel — actions and states', () => {
  it('renders running and error states with multi-result tabs', () => {
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: {
          ...makeTabState({ connectionId: TEST_CONNECTION_ID }),
          tabStatus: 'running',
          results: [resultWith({ resultStatus: 'success' })],
        },
      },
    })

    const { rerender } = render(
      <ResultPanel tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />
    )
    expect(screen.getByText('Executing query...')).toBeInTheDocument()

    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: {
          ...makeTabState({ connectionId: TEST_CONNECTION_ID }),
          tabStatus: 'success',
          activeResultIndex: 1,
          results: [
            resultWith({
              resultStatus: 'success',
              ...withRows([[1]]),
              view: { slot: { columns: ID_INT_COLUMNS, totalRows: 1 } },
            }),
            resultWith({ resultStatus: 'error', errorMessage: 'Broken query' }),
          ],
        },
      },
    })

    rerender(<ResultPanel tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

    expect(screen.getByTestId('result-subtabs')).toHaveTextContent(TEST_TAB_ID)
    expect(screen.getByText('Broken query')).toBeInTheDocument()
  })

  it('suppresses result sub-tabs when hideSubTabs is true', () => {
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: {
          ...makeTabState({ connectionId: TEST_CONNECTION_ID }),
          tabStatus: 'success',
          activeResultIndex: 1,
          results: [
            resultWith({
              resultStatus: 'success',
              ...withRows([[1]]),
              view: { slot: { columns: ID_INT_COLUMNS, totalRows: 1 } },
            }),
            resultWith({ resultStatus: 'error', errorMessage: 'Broken query' }),
          ],
        },
      },
    })

    render(<ResultPanel tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} hideSubTabs />)

    expect(screen.queryByTestId('result-subtabs')).not.toBeInTheDocument()
    expect(screen.getByText('Broken query')).toBeInTheDocument()
  })

  it('shows affected row count for DML success results', () => {
    renderPanel({
      view: { slot: { columns: [] } },
      rows: [],
      affectedRows: DML_AFFECTED_ROWS,
    })

    expect(screen.getByTestId('dml-success')).toHaveTextContent('Query OK3 rows affected')
  })

  it('renders export dialog and closes it through the provided handler', async () => {
    const user = userEvent.setup()
    const closeExportDialogSpy = vi.spyOn(useQueryStore.getState(), 'closeExportDialog')

    renderPanel({
      view: { prompts: { isExportOpen: true } },
    })

    expect(screen.getByTestId('export-dialog-close')).toBeInTheDocument()
    expect(capturedExportDialogProps.resultIndex).toBe(0)

    await user.click(screen.getByTestId('export-dialog-close'))

    expect(closeExportDialogSpy).toHaveBeenCalledWith(querySurfaceRef(TEST_TAB_ID, 0))
  })
})
