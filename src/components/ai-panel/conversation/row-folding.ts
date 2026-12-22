import { isCallRow, type WorkRow } from './conversation-turns'
import { isUnsettledCall } from './step-status'

const ROWS_KEPT_VISIBLE = 4
const FEWEST_FOLDED_ROWS = 4

function isUnsettledRow(row: WorkRow): boolean {
  return isCallRow(row) && isUnsettledCall(row)
}

export function foldedRowCount(rows: WorkRow[]): number {
  const firstUnsettled = rows.findIndex(isUnsettledRow)
  const settledCount = firstUnsettled === -1 ? rows.length : firstUnsettled
  const foldableCount = Math.min(rows.length - ROWS_KEPT_VISIBLE, settledCount)
  return foldableCount >= FEWEST_FOLDED_ROWS ? foldableCount : 0
}
