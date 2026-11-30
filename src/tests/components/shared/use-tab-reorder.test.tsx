import { describe, expect, it } from 'vitest'
import { computeHorizontalTabReorderTarget } from '../../../components/shared/use-tab-reorder'
import { domRect } from '../../helpers/dom-test-utils'
import {
  EXPECTED_AFTER_REORDER_TARGET,
  LEFT_HALF_REORDER_INPUT,
  RIGHT_HALF_REORDER_INPUT,
  TARGET_TAB_BOUNDS,
} from './use-tab-reorder.fixtures'

describe('computeHorizontalTabReorderTarget', () => {
  it('returns before target when pointer is on left half', () => {
    const target = computeHorizontalTabReorderTarget({
      ...LEFT_HALF_REORDER_INPUT,
      targetRect: domRect(TARGET_TAB_BOUNDS),
    })

    expect(target).toEqual({
      targetIndex: 1,
      indicator: 'before',
      insertIndex: 1,
    })
  })

  it('returns after target when pointer is on right half', () => {
    const target = computeHorizontalTabReorderTarget({
      ...RIGHT_HALF_REORDER_INPUT,
      targetRect: domRect(TARGET_TAB_BOUNDS),
    })

    expect(target).toEqual(EXPECTED_AFTER_REORDER_TARGET)
  })
})
