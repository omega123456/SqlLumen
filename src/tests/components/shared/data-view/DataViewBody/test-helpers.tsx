import { act, render } from '@testing-library/react'
import { vi } from 'vitest'
import { DataViewBody } from '../../../../../components/shared/data-view/DataViewBody'
import { queryDataViewSource } from '../../../../../components/query-editor/result-panel/query-data-view-source'
import { queryToolbarReadiness } from '../../../../../components/query-editor/result-panel/result-panel-model'
import { useQueryStore, querySurfaceRef, getActiveResult } from '../../../../../stores/query-store'
import {
  makeTabState,
  mergedTabStateOverrides,
  type MakeTabStateOverrides,
} from '../../../../helpers/query-test-utils'
import { TEST_CONNECTION_ID } from '../../../../helpers/test-constants'
import { BODY_TAB_ID, NO_SLOTS, SECOND_ROW_ID } from './DataViewBody.fixtures'
import type { DataViewSource } from '../../../../../components/shared/data-view/data-view-source'
import * as DataGridViewModule from '../../../../../components/shared/data-view/DataGridView'
import * as DataFormViewModule from '../../../../../components/shared/data-view/DataFormView'
import * as DataTextViewModule from '../../../../../components/shared/data-view/DataTextView'

export function renderBody() {
  const ref = querySurfaceRef(BODY_TAB_ID, 0)
  const result = getActiveResult(useQueryStore.getState().tabs[BODY_TAB_ID])
  return render(
    <DataViewBody
      source={queryDataViewSource({ ref: ref, isActive: true, isTruncated: false, canEdit: false })}
      slots={NO_SLOTS}
      readiness={queryToolbarReadiness(result, result.resultStatus)}
      panelAttributes={{}}
    />
  )
}

export function setupBodyTab(overrides: MakeTabStateOverrides = {}) {
  act(() => {
    useQueryStore.setState({
      tabs: {
        [BODY_TAB_ID]: makeTabState(
          mergedTabStateOverrides(
            {
              status: 'success',
              connectionId: TEST_CONNECTION_ID,
              view: {
                slot: {
                  columns: [
                    { name: 'id', dataType: 'INT' },
                    { name: 'name', dataType: 'VARCHAR' },
                  ],
                  queryId: 'q1',
                },
              },
              rows: [
                [1, 'Alice'],
                [SECOND_ROW_ID, 'Bob'],
              ],
            },
            overrides
          )
        ),
      },
    })
  })
}

export function viewOfBodyTab() {
  return useQueryStore.getState().tabs[BODY_TAB_ID].results[0].view
}

export function mockDataViewSurfaceSpies() {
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
}
