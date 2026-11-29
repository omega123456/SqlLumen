import { describe, it, expect, vi } from 'vitest'
import { useQueryStore, activeQuerySurfaceRef } from '../../../stores/query-store'
import { tableSurfaceRef, useTableDataStore } from '../../../stores/table-data-store'
import { beginRowAction, cancelRowAction } from '../../../stores/data-view/row-action-progress'
import { readView, updateView } from '../../../stores/data-view/route-registry'
import { flat } from '../../helpers/query-test-utils'
import { patchResult, registerQueryStoreSetup } from '../../helpers/query-store-fixtures'
import { makeTableDataTabState } from '../../helpers/table-data-test-utils'

const CANCELLABLE_TAB_ID = 'tab-act'
const THRESHOLD_TAB_ID = 'tab-act2'
const TABLE_PROGRESS_TAB_ID = 'tbl-act'
const REPLACED_ACTION_TAB_ID = 'tab-act3'
const EXPIRED_TAB_ID = 'tab-exp-one'
const SIMPLE_QUERY_SQL = 'SELECT 1'

const COPY_TOTAL_ROWS = 5000
const COPY_DONE_ROWS = 2000
const PASTE_TOTAL_ROWS = 4000
const PASTE_DONE_ROWS = 2000
const PROGRESS_VISIBLE_THRESHOLD_MS = 1000
const TABLE_COPY_TOTAL_ROWS = 3000
const STALE_ACTION_TOTAL_ROWS = 10
const STALE_ACTION_DONE_ROWS = 5
const NEWER_ACTION_TOTAL_ROWS = 20

registerQueryStoreSetup()

describe('row actions', () => {
  it('cancelRowAction calls the cancel hook of a cancellable action once', () => {
    useQueryStore.getState().setContent(CANCELLABLE_TAB_ID, SIMPLE_QUERY_SQL)
    patchResult(CANCELLABLE_TAB_ID, {
      view: { slot: { queryId: 'q-act' } },
    })
    const onCancel = vi.fn()
    const handle = useQueryStore
      .getState()
      .beginRowAction(activeQuerySurfaceRef(CANCELLABLE_TAB_ID), {
        verb: 'Copying',
        total: COPY_TOTAL_ROWS,
        onCancel: onCancel,
      })
    expect(flat(CANCELLABLE_TAB_ID).view.rowAction).toMatchObject({
      cancellable: true,
      total: COPY_TOTAL_ROWS,
    })
    handle.update(COPY_DONE_ROWS)
    cancelRowAction(activeQuerySurfaceRef(CANCELLABLE_TAB_ID))
    cancelRowAction(activeQuerySurfaceRef(CANCELLABLE_TAB_ID))
    expect(onCancel).toHaveBeenCalledExactlyOnceWith()
    expect(handle.finish()).toBe(false)
    expect(flat(CANCELLABLE_TAB_ID).view.rowAction).toBeNull()
  })

  it('updates the visible progress after the 1 s threshold', () => {
    vi.useFakeTimers()
    try {
      useQueryStore.getState().setContent(THRESHOLD_TAB_ID, SIMPLE_QUERY_SQL)
      patchResult(THRESHOLD_TAB_ID, {
        view: { slot: { queryId: 'q-act2' } },
      })
      const handle = useQueryStore
        .getState()
        .beginRowAction(activeQuerySurfaceRef(THRESHOLD_TAB_ID), {
          verb: 'Pasting',
          total: PASTE_TOTAL_ROWS,
        })
      vi.advanceTimersByTime(PROGRESS_VISIBLE_THRESHOLD_MS)
      handle.update(PASTE_DONE_ROWS)
      expect(flat(THRESHOLD_TAB_ID).view.rowAction).toMatchObject({
        visible: true,
        done: PASTE_DONE_ROWS,
      })
      expect(handle.finish()).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps table progress through a page swap and clears it when the action finishes', () => {
    useTableDataStore.setState({
      tabs: {
        [TABLE_PROGRESS_TAB_ID]: makeTableDataTabState({ view: { slot: { queryId: 'page-1' } } }),
      },
    })
    const ref = tableSurfaceRef(TABLE_PROGRESS_TAB_ID)
    const handle = beginRowAction(ref, { verb: 'Copying', total: TABLE_COPY_TOTAL_ROWS })
    updateView(ref, { slot: { queryId: 'page-2' } })
    expect(readView(ref)?.rowAction).toMatchObject({
      verb: 'Copying',
      total: TABLE_COPY_TOTAL_ROWS,
    })
    handle.finish()
    expect(readView(ref)?.rowAction).toBeNull()
  })

  it('never lets a replaced action clear the progress of a newer one', () => {
    useQueryStore.getState().setContent(REPLACED_ACTION_TAB_ID, SIMPLE_QUERY_SQL)
    patchResult(REPLACED_ACTION_TAB_ID, {
      view: { slot: { queryId: 'q-act3' } },
    })
    const ref = activeQuerySurfaceRef(REPLACED_ACTION_TAB_ID)
    const staleHandle = beginRowAction(ref, { verb: 'Copying', total: STALE_ACTION_TOTAL_ROWS })
    updateView(ref, { rowAction: null, slot: { queryId: 'q-act3-rerun' } })
    beginRowAction(ref, { verb: 'Pasting', total: NEWER_ACTION_TOTAL_ROWS })
    staleHandle.update(STALE_ACTION_DONE_ROWS)
    staleHandle.finish()
    expect(readView(ref)?.rowAction).toMatchObject({
      verb: 'Pasting',
      total: NEWER_ACTION_TOTAL_ROWS,
      done: 0,
    })
  })

  it('markResultExpired expires only the given result', () => {
    useQueryStore.getState().setContent(EXPIRED_TAB_ID, SIMPLE_QUERY_SQL)
    patchResult(EXPIRED_TAB_ID, {
      view: { slot: { queryId: 'q-exp-one' } },
    })
    useQueryStore.getState().markResultExpired(EXPIRED_TAB_ID, 0)
    expect(flat(EXPIRED_TAB_ID).view.residency.isExpired).toBe(true)
    useQueryStore.getState().markResultExpired('missing', 0)
    expect(useQueryStore.getState().tabs.missing).toBeUndefined()
  })
})
