import { describe, expect, it } from 'vitest'
import {
  initialDisplayedRows,
  nextDisplayedRows,
  withoutLeavingRows,
  type DisplayedRow,
} from '../../../../components/ai-panel/activity/displayed-rows'
import {
  AFTER_FADE,
  FIRST,
  FROZEN_WITH_NEWCOMER,
  NEWCOMER,
  RESORTED_WITH_LEAVING,
  SECOND,
  THIRD,
} from './displayed-rows.fixtures'

function describeRows(rows: DisplayedRow[]): Array<[string, boolean]> {
  return rows.map((row) => [row.item.key, row.leaving])
}

describe('displayed-rows', () => {
  it('keeps the shown order while frozen, appends new work and leaves finished rows in place to fade', () => {
    const displayed = initialDisplayedRows([FIRST, SECOND, THIRD])

    const frozen = nextDisplayedRows({
      displayed: displayed,
      latest: [THIRD, FIRST, NEWCOMER],
      frozen: true,
    })

    expect(describeRows(frozen)).toEqual(FROZEN_WITH_NEWCOMER)
  })

  it('adopts the latest order when not frozen, keeps a leaving row at its old position, then drops it', () => {
    const displayed = initialDisplayedRows([FIRST, SECOND, THIRD])

    const resorted = nextDisplayedRows({
      displayed: displayed,
      latest: [THIRD, FIRST],
      frozen: false,
    })

    expect(describeRows(resorted)).toEqual(RESORTED_WITH_LEAVING)
    expect(describeRows(withoutLeavingRows(resorted))).toEqual(AFTER_FADE)
  })
})
