import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

vi.unmock('react-markdown')
vi.unmock('remark-gfm')
vi.unmock('rehype-highlight')
import userEvent from '@testing-library/user-event'
import { AiPanel } from '../../../components/ai-panel/AiPanel'
import {
  AiDiffBridgeProvider,
  useRegisterAiDiffHandler,
} from '../../../components/query-editor/ai-diff-bridge-context'
import { applyAssistantEvent } from '../../../stores/ai-store/events'
import { useQueryStore } from '../../../stores/query-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import {
  applySnapshot,
  resetAssistantStore,
  useAssistantStore,
} from '../../../stores/ai-store/sessions'
import { ipc } from '../../ipc-mock'
import { makeAttachedSelection, makeSessionSnapshot } from '../../helpers/ai-test-utils'
import { silenceConsole } from '../../helpers/console-test-utils'
import { resetSettingsStore, settingsWith } from '../../helpers/settings-test-utils'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import {
  CONTINUABLE_ANSWERS,
  CONTINUED_EVENT,
  CONTINUED_REQUEST,
  CONTINUED_SNAPSHOT,
  CONTINUED_TURN,
  PANEL_SESSION_SNAPSHOT,
  SETUP_REQUIRED_OUTCOME,
  SQL_ANSWER_CHAT,
} from './AiPanel.fixtures'

const SCROLLED_PAST_QUESTION_PX = 40

function DiffRegistrationHost({ onDiff }: { onDiff: (sql: string, range: unknown) => void }) {
  useRegisterAiDiffHandler(TEST_TAB_ID, onDiff)
  return null
}

beforeEach(() => {
  silenceConsole()
  vi.clearAllMocks()
  resetWorkspaceStore()
  useQueryStore.setState({ tabs: {} })
  resetAssistantStore()
  resetSettingsStore(
    settingsWith({
      'ai.enabled': 'true',
      'ai.endpoint': 'http://localhost:11434/v1',
      'ai.model': 'qwen3',
    })
  )
  ipc.override('assistant_session_snapshot', () => PANEL_SESSION_SNAPSHOT)
})

describe('AiPanel', () => {
  it('renders header, home, messages and composer with chat settings, and fills the draft from suggestions', async () => {
    const emptySession = makeSessionSnapshot({
      session: `session-${TEST_CONNECTION_ID}`,
      info: { connectionId: TEST_CONNECTION_ID, profileId: 'prof-1', label: 'Commerce' },
    })
    ipc.override('assistant_session_snapshot', () => emptySession)
    const user = userEvent.setup()

    render(<AiPanel connectionId={TEST_CONNECTION_ID} onClose={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByTestId('ai-chat-messages')).toBeInTheDocument()
    })
    expect(screen.getByRole('region', { name: 'AI assistant · Commerce' })).toBeInTheDocument()
    expect(screen.getByTestId('ai-panel-header')).toHaveTextContent('Assistant')
    expect(screen.getByTestId('ai-dock')).toHaveAttribute('data-state', 'idle')
    expect(screen.getByTestId('ai-chat-input')).toBeInTheDocument()
    expect(screen.getByTestId('ai-access-mode')).toHaveTextContent('Reads off')
    expect(screen.getByTestId('ai-reasoning')).toHaveTextContent('Medium')

    const chips = screen.getAllByTestId('ai-suggestion-chip')
    await user.click(chips[0])
    expect(screen.getByTestId<HTMLTextAreaElement>('ai-chat-textarea').value).toBe(
      'What is in this database?'
    )
  })

  it('shows Diff only when the original attached editor is active and unchanged, keeping Copy when stale', async () => {
    const onDiff = vi.fn()
    const user = userEvent.setup()
    const selection = makeAttachedSelection({ tabId: TEST_TAB_ID, sql: 'SELECT * FROM users' })

    useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT * FROM users')
    useWorkspaceStore.setState({
      activeTabByConnection: { [TEST_CONNECTION_ID]: TEST_TAB_ID },
    })
    applySnapshot({ connectionId: TEST_CONNECTION_ID, snapshot: PANEL_SESSION_SNAPSHOT })
    useAssistantStore.setState({ chatAttachments: { [SQL_ANSWER_CHAT.chat]: selection } })

    render(
      <AiDiffBridgeProvider>
        <DiffRegistrationHost onDiff={onDiff} />
        <AiPanel connectionId={TEST_CONNECTION_ID} onClose={vi.fn()} />
      </AiDiffBridgeProvider>
    )

    await waitFor(() => {
      expect(screen.getByTestId('ai-code-diff-button')).toBeInTheDocument()
    })
    await user.click(screen.getByTestId('ai-code-diff-button'))
    expect(onDiff).toHaveBeenCalledWith('SELECT id FROM users WHERE active = 1;\n', selection.range)

    act(() => {
      useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT * FROM orders')
    })

    await waitFor(() => {
      expect(screen.queryByTestId('ai-code-diff-button')).not.toBeInTheDocument()
    })
    expect(screen.getByTestId('ai-code-copy-button')).toBeInTheDocument()
  })

  it('shows setup required when endpoint or chat model is missing, without requiring embeddings', async () => {
    resetSettingsStore(
      settingsWith({
        'ai.enabled': 'true',
        'ai.endpoint': '',
        'ai.model': '',
        'ai.embeddingModel': '',
      })
    )

    render(<AiPanel connectionId={TEST_CONNECTION_ID} onClose={vi.fn()} />)
    expect(screen.getByTestId('ai-setup-required')).toBeInTheDocument()
    expect(screen.queryByTestId('ai-chat-messages')).not.toBeInTheDocument()
    expect(screen.queryByTestId('ai-chat-textarea')).not.toBeInTheDocument()

    act(() => {
      resetSettingsStore(
        settingsWith({
          'ai.enabled': 'true',
          'ai.endpoint': 'http://localhost:11434/v1',
          'ai.model': 'qwen3',
          'ai.embeddingModel': '',
        })
      )
    })

    await waitFor(() => {
      expect(screen.queryByTestId('ai-setup-required')).not.toBeInTheDocument()
      expect(screen.getByTestId('ai-chat-messages')).toBeInTheDocument()
    })
  })

  it.each(CONTINUABLE_ANSWERS)(
    'continues a $outcome.outcome answer as a visible follow-up and focuses the live status',
    async ({ outcome, banner, actions }) => {
      const user = userEvent.setup()
      applySnapshot({ connectionId: TEST_CONNECTION_ID, snapshot: PANEL_SESSION_SNAPSHOT })
      const nextSelection = makeAttachedSelection({ tabId: TEST_TAB_ID })
      useAssistantStore.setState({
        outcomes: { [SQL_ANSWER_CHAT.chat]: outcome },
        pendingAttachments: { [TEST_CONNECTION_ID]: nextSelection },
      })
      ipc.override('assistant_send_turn', () => ({
        turn: CONTINUED_TURN,
        snapshot: CONTINUED_SNAPSHOT,
      }))

      render(<AiPanel connectionId={TEST_CONNECTION_ID} onClose={vi.fn()} />)

      const outcomeNotice = await screen.findByTestId('ai-turn-outcome')
      expect(outcomeNotice).toHaveTextContent(banner)
      const actionButtons = within(outcomeNotice).getAllByRole('button')
      expect(actionButtons.map((button) => button.textContent)).toEqual(actions)
      await user.dblClick(screen.getByRole('button', { name: 'Continue' }))
      expect(ipc.payloads('assistant_send_turn')).toEqual([CONTINUED_REQUEST])
      expect(screen.getByTestId('ai-context-chip')).toHaveTextContent(nextSelection.sql)
      expect(screen.queryByTestId('ai-turn-outcome')).not.toBeInTheDocument()

      act(() => applyAssistantEvent(CONTINUED_EVENT))
      await waitFor(() => expect(screen.getByRole('button', { name: 'Thinking…' })).toHaveFocus())
      expect(screen.getByText(CONTINUED_REQUEST.question)).toBeInTheDocument()
    }
  )

  it('names the open chat in the header once its first question scrolls away', async () => {
    applySnapshot({ connectionId: TEST_CONNECTION_ID, snapshot: PANEL_SESSION_SNAPSHOT })
    render(<AiPanel connectionId={TEST_CONNECTION_ID} onClose={vi.fn()} />)
    const title = await screen.findByTestId('ai-chat-selector-trigger')
    const log = screen.getByTestId('ai-chat-messages')
    expect(title).toHaveTextContent('Assistant')

    fireEvent.scroll(log, { target: { scrollTop: SCROLLED_PAST_QUESTION_PX } })
    expect(title).toHaveTextContent(SQL_ANSWER_CHAT.title)
    fireEvent.scroll(log, { target: { scrollTop: 0 } })
    expect(title).toHaveTextContent('Assistant')
  })

  it('shows connection errors and turn outcomes with settings and retry actions', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_send_turn', () => ({
      turn: 'turn-retry',
      snapshot: PANEL_SESSION_SNAPSHOT,
    }))
    applySnapshot({ connectionId: TEST_CONNECTION_ID, snapshot: PANEL_SESSION_SNAPSHOT })
    useAssistantStore.setState({
      connectionErrors: { [TEST_CONNECTION_ID]: 'Network dropped' },
      outcomes: {
        [SQL_ANSWER_CHAT.chat]: SETUP_REQUIRED_OUTCOME,
      },
    })

    render(<AiPanel connectionId={TEST_CONNECTION_ID} onClose={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByTestId('ai-error-banner')).toHaveTextContent('Network dropped')
    })
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByTestId('ai-error-banner')).not.toBeInTheDocument()

    expect(screen.getByTestId('ai-turn-outcome')).toHaveTextContent(
      'Model lacks native tool calling'
    )
    await user.click(screen.getByRole('button', { name: 'AI settings' }))
    expect(useSettingsStore.getState().isDialogOpen).toBe(true)

    await user.click(screen.getByTestId('ai-error-retry-button'))
    expect(ipc.payloads('assistant_send_turn')).toEqual([
      {
        session: PANEL_SESSION_SNAPSHOT.session,
        chat: SQL_ANSWER_CHAT.chat,
        question: SETUP_REQUIRED_OUTCOME.question,
        attachment: null,
        skill: SETUP_REQUIRED_OUTCOME.skill,
      },
    ])
  })
})
