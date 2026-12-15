import type { ActivityItem } from '../../../stores/ai-store/activity-sections'

export interface DisplayedRow<TItem extends ActivityItem = ActivityItem> {
  item: TItem
  leaving: boolean
}

export interface RowUpdate<TItem extends ActivityItem> {
  displayed: DisplayedRow<TItem>[]
  latest: TItem[]
  frozen: boolean
}

interface PlacedRow<TItem extends ActivityItem> {
  index: number
  row: DisplayedRow<TItem>
}

function liveRow<TItem extends ActivityItem>(item: TItem): DisplayedRow<TItem> {
  return { item: item, leaving: false }
}

export function initialDisplayedRows<TItem extends ActivityItem>(
  latest: TItem[]
): DisplayedRow<TItem>[] {
  return latest.map(liveRow)
}

function keepDisplayedOrder<TItem extends ActivityItem>({
  displayed,
  latest,
}: RowUpdate<TItem>): DisplayedRow<TItem>[] {
  const latestByKey = new Map(latest.map((item) => [item.key, item]))
  const kept = displayed.flatMap((row) => {
    const current = latestByKey.get(row.item.key)
    return current ? [liveRow(current)] : []
  })
  const keptKeys = new Set(kept.map((row) => row.item.key))
  const added = latest.filter((item) => !keptKeys.has(item.key)).map(liveRow)
  return [...kept, ...added]
}

function liveRowsInOrder<TItem extends ActivityItem>(
  update: RowUpdate<TItem>
): DisplayedRow<TItem>[] {
  if (update.frozen) return keepDisplayedOrder(update)
  return update.latest.map(liveRow)
}

function leavingRows<TItem extends ActivityItem>({
  displayed,
  latest,
}: RowUpdate<TItem>): PlacedRow<TItem>[] {
  const latestKeys = new Set(latest.map((item) => item.key))
  return displayed.flatMap((row, index) => {
    if (latestKeys.has(row.item.key)) return []
    return [{ index: index, row: { item: row.item, leaving: true } }]
  })
}

export function nextDisplayedRows<TItem extends ActivityItem>(
  update: RowUpdate<TItem>
): DisplayedRow<TItem>[] {
  const rows = liveRowsInOrder(update)
  for (const placed of leavingRows(update)) {
    rows.splice(placed.index, 0, placed.row)
  }
  return rows
}

export function withoutLeavingRows<TItem extends ActivityItem>(
  rows: DisplayedRow<TItem>[]
): DisplayedRow<TItem>[] {
  return rows.filter((row) => !row.leaving)
}
