import { describe, expect, it } from 'vitest'
import { nextSelectionResetState } from '../../../components/shared/selection-reset-state'

const INITIAL_RESET_KEY = 2
const PREVIOUS_CHECKED_COUNT = 3
const NEXT_RESET_KEY = 3

describe('nextSelectionResetState', () => {
  it('bumps the reset key when the checked rows are cleared', () => {
    expect(
      nextSelectionResetState({ resetKey: INITIAL_RESET_KEY, prevCount: PREVIOUS_CHECKED_COUNT }, 0)
    ).toEqual({
      resetKey: NEXT_RESET_KEY,
      prevCount: 0,
    })
  })
})
