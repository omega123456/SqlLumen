import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  AiDiffBridgeProvider,
  useRegisterAiDiffHandler,
  useAiDiffTrigger,
} from '../../../components/query-editor/ai-diff-bridge-context'
import { FIRST_LINE_SELECTION_RANGE } from './ai-diff-bridge-context.fixtures'

describe('AiDiffBridgeProvider', () => {
  it('invokes the registered handler when trigger is called', async () => {
    const handler = vi.fn()

    function Inner() {
      const trigger = useAiDiffTrigger()
      useRegisterAiDiffHandler('t1', handler)
      return (
        <button
          type="button"
          data-testid="go"
          onClick={() => {
            trigger('t1', 'SELECT 1', FIRST_LINE_SELECTION_RANGE)
          }}
        >
          go
        </button>
      )
    }

    const user = userEvent.setup()
    render(
      <AiDiffBridgeProvider>
        <Inner />
      </AiDiffBridgeProvider>
    )

    await user.click(screen.getByTestId('go'))
    expect(handler).toHaveBeenCalledWith('SELECT 1', FIRST_LINE_SELECTION_RANGE)
  })
})
