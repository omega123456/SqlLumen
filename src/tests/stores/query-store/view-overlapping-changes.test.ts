import { describe, it, expect } from 'vitest'
import { act } from '@testing-library/react'
import { ipc, expectToast } from '../../ipc-mock'
import { useQueryStore, activeQuerySurfaceRef, querySurfaceRef } from '../../../stores/query-store'
import { retryViewChange } from '../../../stores/data-view/view-actions'
import { getResultSurface } from '../../../lib/result-window-cache'
import { rowsOf } from '../../helpers/query-test-utils'
import { registerQueryEditStoreSetup, resultWith } from '../../helpers/query-store-fixtures'
import { FIRST_WINDOW_ROWS } from '../../helpers/shared-ipc-fixtures'
import { TEST_TAB_ID } from '../../helpers/test-constants'
import {
  PEOPLE_BASE_INDICES_ALL,
  PEOPLE_DESC_AFTER_TOMBSTONE_ROWS,
  PEOPLE_FILTER_A,
  PEOPLE_FILTERED_BASE_INDICES,
  PEOPLE_FILTERED_ROW_COUNT,
  PEOPLE_FILTERED_ROWS,
  PEOPLE_REVERSED_BASE_INDICES,
  PEOPLE_REVERSED_ROWS,
  PEOPLE_ROWS,
  PEOPLE_SERVER_MOVED_WINDOW,
  PEOPLE_TOMBSTONE_WINDOW,
  VIEW_VERSION_2,
  VIEW_VERSION_3,
  VIEW_VERSION_4,
  peopleViewResponse,
} from './edit.fixtures'
import {
  deferSetResultView,
  firstQueryResult,
  flushViewMicrotasks,
  registerPeopleViewSetup,
} from './view-test-helpers'

registerQueryEditStoreSetup()

describe('overlapping view changes (D15)', () => {
  const TAB = TEST_TAB_ID

  registerPeopleViewSetup()

  it('an older success updates the latest known version; a superseded newer request is re-issued once and painted', async () => {
    const pending = deferSetResultView()

    act(() => {
      useQueryStore.getState().applyQueryFilters(querySurfaceRef(TAB, 0), PEOPLE_FILTER_A)
    })
    let sortPromise: Promise<void> = Promise.resolve()
    act(() => {
      sortPromise = useQueryStore
        .getState()
        .sortResults(activeQuerySurfaceRef(TAB), { column: 'name', direction: 'asc' })
    })
    expect(pending.map((call) => call.args.baseViewVersion)).toEqual([1, 1])
    expect(pending[1].args.viewSpec).toEqual({
      sort: { column: 'name', direction: 'asc' },
      filters: PEOPLE_FILTER_A,
    })

    await act(async () => {
      pending[0].resolve(
        peopleViewResponse(VIEW_VERSION_2, PEOPLE_FILTERED_ROWS, PEOPLE_FILTERED_BASE_INDICES)
      )
      await flushViewMicrotasks()
    })
    expect(firstQueryResult().latestKnownViewVersion).toBe(VIEW_VERSION_2)
    expect(firstQueryResult().view.slot.viewVersion).toBe(1)
    expect(firstQueryResult().view.spec.filters).toEqual([])

    await act(async () => {
      pending[1].reject(new Error('view_superseded: current=2'))
      await flushViewMicrotasks()
    })
    expect(pending.map((call) => call.args.baseViewVersion)).toEqual([1, 1, VIEW_VERSION_2])

    await act(async () => {
      pending[2].resolve(
        peopleViewResponse(VIEW_VERSION_3, PEOPLE_FILTERED_ROWS, PEOPLE_FILTERED_BASE_INDICES)
      )
      await sortPromise
    })
    const painted = firstQueryResult()
    expect(painted.view.slot.viewVersion).toBe(VIEW_VERSION_3)
    expect(painted.view.spec.sort?.column).toBe('name')
    expect(painted.view.spec.filters).toEqual(PEOPLE_FILTER_A)
    expect(painted.view.spec.error).toBeNull()

    ipc.overridePayload('fetch_result_window', (args) => ({
      offset: args?.offset,
      rows: [],
      baseIndices: [],
      viewRowCount: PEOPLE_FILTERED_ROW_COUNT,
      viewVersion: VIEW_VERSION_3,
    }))
    expect(getResultSurface(TAB, 0)?.viewVersion).toBe(VIEW_VERSION_3)
  })

  it('a second refusal reverts to the latest successful view and shows the view-error band', async () => {
    const pending = deferSetResultView()
    act(() => {
      useQueryStore.getState().applyQueryFilters(querySurfaceRef(TAB, 0), PEOPLE_FILTER_A)
    })
    let sortPromise: Promise<void> = Promise.resolve()
    act(() => {
      sortPromise = useQueryStore
        .getState()
        .sortResults(activeQuerySurfaceRef(TAB), { column: 'name', direction: 'asc' })
    })
    await act(async () => {
      pending[0].resolve(
        peopleViewResponse(VIEW_VERSION_2, PEOPLE_FILTERED_ROWS, PEOPLE_FILTERED_BASE_INDICES)
      )
      pending[1].reject(new Error('view_superseded: current=2'))
      await flushViewMicrotasks()
    })
    await act(async () => {
      pending[2].reject(new Error('view_superseded: current=2'))
      await sortPromise
    })

    expect(pending.map((call) => call.args.baseViewVersion)).toEqual([1, 1, VIEW_VERSION_2])
    const reverted = firstQueryResult()
    expect(reverted.view.slot.viewVersion).toBe(VIEW_VERSION_2)
    expect(reverted.view.spec.filters).toEqual(PEOPLE_FILTER_A)
    expect(reverted.view.spec.sort).toBeNull()
    expect(reverted.view.spec.error).toBe('view_superseded: current=2')
    expect(reverted.view.spec.applying).not.toBe('sort')
    expect(rowsOf(TAB)).toEqual(PEOPLE_FILTERED_ROWS)
    await expectToast('error', "Couldn't apply sort or filter")
  })

  it('a newer request failing with a non-superseded error reverts to the latest success without re-issuing', async () => {
    const pending = deferSetResultView()
    act(() => {
      useQueryStore.getState().applyQueryFilters(querySurfaceRef(TAB, 0), PEOPLE_FILTER_A)
    })
    let sortPromise: Promise<void> = Promise.resolve()
    act(() => {
      sortPromise = useQueryStore
        .getState()
        .sortResults(activeQuerySurfaceRef(TAB), { column: 'missing', direction: 'asc' })
    })
    await act(async () => {
      pending[0].resolve(
        peopleViewResponse(VIEW_VERSION_2, PEOPLE_FILTERED_ROWS, PEOPLE_FILTERED_BASE_INDICES)
      )
      pending[1].reject(new Error("Sort column 'missing' not found"))
      await sortPromise
    })

    expect(pending.map((call) => call.args.baseViewVersion)).toEqual([1, 1])
    expect(firstQueryResult().view.slot.viewVersion).toBe(VIEW_VERSION_2)
    expect(firstQueryResult().view.spec.filters).toEqual(PEOPLE_FILTER_A)
    expect(firstQueryResult().view.spec.error).toBe("Sort column 'missing' not found")
  })

  it('with no successful view, keeps the server view and refetches it when its version moved on', async () => {
    const pending = deferSetResultView()
    ipc.override('fetch_result_window', () => PEOPLE_SERVER_MOVED_WINDOW)
    let sortPromise: Promise<void> = Promise.resolve()
    act(() => {
      sortPromise = useQueryStore
        .getState()
        .sortResults(activeQuerySurfaceRef(TAB), { column: 'id', direction: 'asc' })
    })
    await act(async () => {
      pending[0].reject(new Error('view_superseded: current=4'))
      await flushViewMicrotasks()
    })
    await act(async () => {
      pending[1].reject(new Error('view_superseded: current=4'))
      await sortPromise
    })

    expect(ipc.payloads('fetch_result_window')).toEqual([
      expect.objectContaining({ viewVersion: VIEW_VERSION_4, offset: 0 }),
    ])
    expect(firstQueryResult().view.slot.viewVersion).toBe(VIEW_VERSION_4)
    expect(firstQueryResult().view.spec.error).toBe('view_superseded: current=4')
    expect(rowsOf(TAB)).toEqual([PEOPLE_ROWS[1]])
  })

  it('with no successful view and no newer version, only shows the band', async () => {
    ipc.override('set_result_view', () => {
      throw new Error('boom')
    })
    await act(async () => {
      await useQueryStore
        .getState()
        .sortResults(activeQuerySurfaceRef(TAB), { column: 'id', direction: 'asc' })
    })
    expect(firstQueryResult().view.slot.viewVersion).toBe(1)
    expect(firstQueryResult().view.spec.sort).toBeNull()
    expect(firstQueryResult().view.spec.error).toBe('boom')
    expect(rowsOf(TAB)).toEqual(PEOPLE_ROWS)
  })

  it('keeps the band when refetching the server view also fails', async () => {
    const pending = deferSetResultView()
    ipc.override('fetch_result_window', () => {
      throw new Error('offline')
    })
    let sortPromise: Promise<void> = Promise.resolve()
    act(() => {
      sortPromise = useQueryStore
        .getState()
        .sortResults(activeQuerySurfaceRef(TAB), { column: 'id', direction: 'asc' })
    })
    await act(async () => {
      pending[0].reject(new Error('view_superseded: current=4'))
      await flushViewMicrotasks()
      pending[1].reject(new Error('view_superseded: current=4'))
      await sortPromise
    })
    expect(firstQueryResult().view.spec.error).toBe('view_superseded: current=4')
    expect(firstQueryResult().view.spec.applying).not.toBe('sort')
  })

  it('a success older than a tombstone write repaints the server view with its spec', async () => {
    const pending = deferSetResultView()
    let sortPromise: Promise<void> = Promise.resolve()
    act(() => {
      sortPromise = useQueryStore
        .getState()
        .sortResults(activeQuerySurfaceRef(TAB), { column: 'name', direction: 'desc' })
    })
    act(() => {
      useQueryStore.setState((state) => {
        const tab = state.tabs[TAB]
        return {
          tabs: {
            ...state.tabs,
            [TAB]: {
              ...tab,
              results: [
                resultWith(
                  {
                    view: { slot: { viewVersion: VIEW_VERSION_3 } },
                    latestKnownViewVersion: VIEW_VERSION_3,
                  },
                  tab.results[0]
                ),
              ],
            },
          },
        }
      })
    })
    ipc.override('fetch_result_window', () => PEOPLE_TOMBSTONE_WINDOW)
    await act(async () => {
      pending[0].resolve(
        peopleViewResponse(VIEW_VERSION_2, PEOPLE_REVERSED_ROWS, PEOPLE_REVERSED_BASE_INDICES)
      )
      await sortPromise
    })

    expect(ipc.payloads('fetch_result_window')).toEqual([
      expect.objectContaining({
        viewVersion: VIEW_VERSION_3,
        offset: 0,
        limit: FIRST_WINDOW_ROWS,
      }),
    ])
    const painted = firstQueryResult()
    expect(painted.view.slot.viewVersion).toBe(VIEW_VERSION_3)
    expect(painted.view.spec.sort).toEqual({ column: 'name', direction: 'desc' })
    expect(painted.view.spec.applying).not.toBe('sort')
    expect(painted.view.spec.error).toBeNull()
    expect(rowsOf(TAB)).toEqual(PEOPLE_DESC_AFTER_TOMBSTONE_ROWS)
  })

  it('settles with the view-error band when repainting the server view fails', async () => {
    const pending = deferSetResultView()
    let sortPromise: Promise<void> = Promise.resolve()
    act(() => {
      sortPromise = useQueryStore
        .getState()
        .sortResults(activeQuerySurfaceRef(TAB), { column: 'name', direction: 'desc' })
    })
    act(() => {
      useQueryStore.setState((state) => {
        const tab = state.tabs[TAB]
        return {
          tabs: {
            ...state.tabs,
            [TAB]: {
              ...tab,
              results: [{ ...tab.results[0], latestKnownViewVersion: VIEW_VERSION_3 }],
            },
          },
        }
      })
    })
    ipc.override('fetch_result_window', () => {
      throw new Error('offline')
    })
    await act(async () => {
      pending[0].resolve(peopleViewResponse(VIEW_VERSION_2, PEOPLE_ROWS, PEOPLE_BASE_INDICES_ALL))
      await sortPromise
    })
    expect(firstQueryResult().view.spec.applying).not.toBe('sort')
    expect(firstQueryResult().view.spec.error).toBe('offline')
  })

  it('Retry re-issues the latest requested spec', async () => {
    ipc.override('set_result_view', () => {
      throw new Error('boom')
    })
    await act(async () => {
      useQueryStore.getState().applyQueryFilters(querySurfaceRef(TAB, 0), PEOPLE_FILTER_A)
      await flushViewMicrotasks()
    })
    expect(firstQueryResult().view.spec.error).toBe('boom')

    ipc.override('set_result_view', () =>
      peopleViewResponse(VIEW_VERSION_2, PEOPLE_FILTERED_ROWS, PEOPLE_FILTERED_BASE_INDICES)
    )
    await act(async () => {
      retryViewChange(activeQuerySurfaceRef(TAB))
      await flushViewMicrotasks()
    })
    expect(ipc.payloads('set_result_view')[1]).toMatchObject({
      viewSpec: { sort: null, filters: PEOPLE_FILTER_A },
    })
    expect(firstQueryResult().view.spec.error).toBeNull()
    expect(firstQueryResult().view.spec.filters).toEqual(PEOPLE_FILTER_A)
  })

  it('retryViewChange is a no-op for unknown tabs', () => {
    retryViewChange(activeQuerySurfaceRef('missing'))
    expect(ipc.payloads('set_result_view')).toEqual([])
  })
})
