import { describe, expect, it } from 'vitest'
import { computePopupPosition } from '../../../components/shared/useDateTimePickerPosition'
import {
  LEFT_EDGE_ANCHOR,
  LOWER_VIEWPORT_ANCHOR,
  NARROW_VIEWPORT,
  STANDARD_VIEWPORT,
} from './useDateTimePickerPosition.fixtures'

const ANCHOR_GAP_PX = 4
const MINIMUM_LEFT_PX = 4

describe('computePopupPosition', () => {
  it('pins the popup bottom just above the anchor when only the space above fits it', () => {
    expect(computePopupPosition(LOWER_VIEWPORT_ANCHOR, STANDARD_VIEWPORT)).toEqual({
      bottom: STANDARD_VIEWPORT.height - LOWER_VIEWPORT_ANCHOR.top + ANCHOR_GAP_PX,
      left: LOWER_VIEWPORT_ANCHOR.left,
    })
  })

  it('never positions the popup left of the minimum inset', () => {
    expect(computePopupPosition(LEFT_EDGE_ANCHOR, NARROW_VIEWPORT).left).toBe(MINIMUM_LEFT_PX)
  })
})
