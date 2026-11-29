import { describe, expect, it } from 'vitest'
import { computeHorizontalTabReorderTarget } from '../../../components/shared/use-tab-reorder'
import { domRect } from '../../helpers/dom-test-utils'

describe('computeHorizontalTabReorderTarget', () => {
  it('returns before target when pointer is on left half', () => {
    const target = computeHorizontalTabReorderTarget({
      draggingIndex: 3,
      targetIndex: 1,
      pointerClientX: 120,
      targetRect: domRect({ left: 100, width: 80 }),
    })

    expect(target).toEqual({
      targetIndex: 1,
      indicator: 'before',
      insertIndex: 1,
    })
  })

  it('returns after target when pointer is on right half', () => {
    const target = computeHorizontalTabReorderTarget({
      draggingIndex: 0,
      targetIndex: 1,
      pointerClientX: 170,
      targetRect: domRect({ left: 100, width: 80 }),
    })

    expect(target).toEqual({
      targetIndex: 1,
      indicator: 'after',
      insertIndex: 2,
    })
  })
})
