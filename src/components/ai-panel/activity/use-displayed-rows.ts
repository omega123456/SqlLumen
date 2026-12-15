import { useEffect, useState } from 'react'
import type { ActivityItem } from '../../../stores/ai-store/activity-sections'
import {
  initialDisplayedRows,
  nextDisplayedRows,
  withoutLeavingRows,
  type DisplayedRow,
} from './displayed-rows'

export const FINISHED_ROW_FADE_MS = 100

interface DisplayedRowsView<TItem extends ActivityItem> {
  latest: TItem[]
  frozen: boolean
  rows: DisplayedRow<TItem>[]
}

function hasLeavingRow<TItem extends ActivityItem>(rows: DisplayedRow<TItem>[]): boolean {
  return rows.some((row) => row.leaving)
}

export function useDisplayedRows<TItem extends ActivityItem>(
  latest: TItem[],
  frozen: boolean
): DisplayedRow<TItem>[] {
  const [view, setView] = useState<DisplayedRowsView<TItem>>(() => ({
    latest: latest,
    frozen: frozen,
    rows: initialDisplayedRows(latest),
  }))
  const isOutdated = view.latest !== latest || view.frozen !== frozen
  if (isOutdated) {
    const rows = nextDisplayedRows({ displayed: view.rows, latest: latest, frozen: frozen })
    setView({ latest: latest, frozen: frozen, rows: rows })
  }

  const fading = hasLeavingRow(view.rows)
  useEffect(() => {
    if (!fading) return
    const timer = window.setTimeout(
      () => setView((current) => ({ ...current, rows: withoutLeavingRows(current.rows) })),
      FINISHED_ROW_FADE_MS
    )
    return () => window.clearTimeout(timer)
  }, [fading])

  return view.rows
}
