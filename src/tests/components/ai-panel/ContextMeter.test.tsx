import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ContextMeter } from '../../../components/ai-panel/ContextMeter'
import { EMPTY_CHAT_CONTEXT } from '../../../lib/ai-commands'
import { applySnapshot, resetAssistantStore } from '../../../stores/ai-store/sessions'
import { ipc } from '../../ipc-mock'
import { TEST_CONN, TEST_SESSION, TWO_CHAT_SESSION } from './assistant.fixtures'
import {
  APPROACHING_CONTEXT,
  APPROACHING_EXPECTED,
  EMPTY_EXPECTED,
  ESTIMATED_CONTEXT,
  ESTIMATED_EXPECTED,
  FAILED_CONTEXT,
  FULL_CONTEXT,
  STATUS_EXPECTED,
  SUMMARISED_CONTEXT,
  TRIMMED_CONTEXT,
} from './ContextMeter.fixtures'

beforeEach(() => {
  resetAssistantStore()
  applySnapshot({ connectionId: TEST_CONN, snapshot: TWO_CHAT_SESSION })
})

const NO_VISIBLE_TEXT = /^$/

function meter() {
  return screen.getByTestId('ai-context-meter')
}

describe('ContextMeter', () => {
  it('shows an approaching reading, its tooltip and breakdown, and starts a new chat', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_create_chat', () => TWO_CHAT_SESSION)
    render(<ContextMeter connectionId={TEST_CONN} context={APPROACHING_CONTEXT} />)

    expect(meter()).toHaveAccessibleName(APPROACHING_EXPECTED.name)
    expect(meter()).toHaveTextContent(APPROACHING_EXPECTED.label)
    expect(meter()).toHaveAttribute('data-tone', 'warning')

    await user.hover(meter())
    expect(screen.getByRole('tooltip')).toHaveTextContent(APPROACHING_EXPECTED.tooltip)
    expect(meter()).toHaveAccessibleDescription(APPROACHING_EXPECTED.tooltip)
    await user.unhover(meter())
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

    await user.click(meter())
    expect(meter()).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('region', { name: 'Context window' })).toHaveTextContent(
      APPROACHING_EXPECTED.panel
    )

    await user.click(screen.getByTestId('ai-context-new-chat'))
    await waitFor(() => {
      expect(ipc.payloads('assistant_create_chat')).toEqual([
        expect.objectContaining({ session: TEST_SESSION }),
      ])
    })

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('region', { name: 'Context window' })).not.toBeInTheDocument()
    expect(meter()).toHaveFocus()
  })

  it('labels estimated and missing readings and closes the panel on an outside click', async () => {
    const user = userEvent.setup()
    const { rerender } = render(
      <>
        <ContextMeter connectionId={TEST_CONN} context={ESTIMATED_CONTEXT} />
        <p>Outside</p>
      </>
    )

    expect(meter()).toHaveAccessibleName(ESTIMATED_EXPECTED.name)
    expect(meter()).toHaveTextContent(NO_VISIBLE_TEXT)
    expect(meter()).toHaveAttribute('data-tone', 'quiet')
    await user.click(meter())
    expect(screen.getByRole('region', { name: 'Context window' })).toHaveTextContent(
      ESTIMATED_EXPECTED.panel
    )
    expect(screen.queryByTestId('ai-context-new-chat')).not.toBeInTheDocument()
    await user.click(screen.getByText('Outside'))
    expect(screen.queryByRole('region', { name: 'Context window' })).not.toBeInTheDocument()

    rerender(<ContextMeter connectionId={TEST_CONN} context={EMPTY_CHAT_CONTEXT} />)
    expect(meter()).toHaveAccessibleName(EMPTY_EXPECTED.name)
    expect(meter()).toHaveTextContent(NO_VISIBLE_TEXT)
    expect(screen.queryByTestId('ai-context-meter-arc')).not.toBeInTheDocument()
    await user.hover(meter())
    expect(screen.getByRole('tooltip')).toHaveTextContent(EMPTY_EXPECTED.tooltip)
  })

  it.each([
    { context: FULL_CONTEXT, tone: 'warning', status: STATUS_EXPECTED.full },
    { context: FAILED_CONTEXT, tone: 'error', status: STATUS_EXPECTED.failed },
    { context: SUMMARISED_CONTEXT, tone: 'quiet', status: STATUS_EXPECTED.summarised },
    { context: TRIMMED_CONTEXT, tone: 'quiet', status: STATUS_EXPECTED.trimmed },
  ])('shows the $tone status "$status"', async ({ context, tone, status }) => {
    const user = userEvent.setup()
    render(<ContextMeter connectionId={TEST_CONN} context={context} />)

    expect(meter()).toHaveAttribute('data-tone', tone)
    await user.click(meter())
    expect(screen.getByTestId('ai-context-panel-status')).toHaveTextContent(status)
  })

  it('tells a chat at its summary point that the summary runs next', async () => {
    const user = userEvent.setup()
    render(<ContextMeter connectionId={TEST_CONN} context={FULL_CONTEXT} />)

    expect(meter()).toHaveTextContent('Context 100%')
    await user.hover(meter())
    expect(screen.getByRole('tooltip')).toHaveTextContent(STATUS_EXPECTED.fullTooltip)
  })
})
