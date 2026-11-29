import { act } from '@testing-library/react'
import { vi } from 'vitest'
import { resultWith } from '../../../helpers/query-store-fixtures'
import { useQueryStore, type ResultPatch, type TabQueryState } from '../../../../stores/query-store'
import * as DataToolbarModule from '../../../../components/shared/data-view/DataToolbar'
import type { DataViewSource } from '../../../../components/shared/data-view/data-view-source'
import * as DataGridViewModule from '../../../../components/shared/data-view/DataGridView'
import * as DataFormViewModule from '../../../../components/shared/data-view/DataFormView'
import * as DataTextViewModule from '../../../../components/shared/data-view/DataTextView'
import * as FilterDialogModule from '../../../../components/dialogs/FilterDialog'
import { ID_INT_COLUMNS, makeTabState } from '../../../helpers/query-test-utils'

export const SAMPLE_ROW_COUNT = 2

export const SAMPLE_RESULT = resultWith({
  resultStatus: 'success' as const,
  view: {
    slot: { columns: ID_INT_COLUMNS, totalRows: SAMPLE_ROW_COUNT, viewRowCount: SAMPLE_ROW_COUNT },
  },
})

export function spyOnResultPanelViews() {
  vi.spyOn(DataToolbarModule, 'DataToolbar').mockImplementation(
    ({ source }: { source: DataViewSource }) => (
      <div data-testid="result-toolbar">{source.ref.tabId}</div>
    )
  )
  vi.spyOn(DataGridViewModule.DataGridView, 'type').mockImplementation(
    ({ source }: { source: DataViewSource }) => (
      <div data-testid="grid-view">Grid surface: {source.ref.tabId}</div>
    )
  )
  vi.spyOn(DataFormViewModule, 'DataFormView').mockImplementation(
    ({ source }: { source: DataViewSource }) => (
      <div data-testid="form-view">Form surface: {source.ref.tabId}</div>
    )
  )
  vi.spyOn(DataTextViewModule, 'DataTextView').mockImplementation(
    ({ source }: { source: DataViewSource }) => (
      <div data-testid="text-view">Text surface: {source.ref.tabId}</div>
    )
  )
  vi.spyOn(FilterDialogModule, 'FilterDialog').mockImplementation(() => <></>)
}

export function seedDefaultResultPanelTab() {
  act(() => {
    useQueryStore.setState({
      tabs: {
        tab1: makeTabState({
          tabStatus: 'success',
          connectionId: 'c1',
          results: [SAMPLE_RESULT],
        }),
      },
    })
  })
}

export function setResultPanelPatch(patch: ResultPatch, tabPatch: Partial<TabQueryState> = {}) {
  act(() => {
    useQueryStore.setState((state) => ({
      tabs: {
        ...state.tabs,
        tab1: {
          ...state.tabs.tab1,
          ...tabPatch,
          results: [
            resultWith(patch, resultWith({ view: { slot: { queryId: 'q-1' } } }, SAMPLE_RESULT)),
          ],
        },
      },
    }))
  })
}
