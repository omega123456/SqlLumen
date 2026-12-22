import { beforeEach, describe, expect, it } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NewChatHome } from '../../../components/ai-panel/NewChatHome'
import { attachmentDiffStatus } from '../../../stores/ai-store/attachments'
import { resetAssistantStore, useAssistantStore } from '../../../stores/ai-store/sessions'
import { useQueryStore } from '../../../stores/query-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { makeChatSnapshot, seedConnectionSession } from '../../helpers/ai-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { queryTab } from '../../helpers/workspace-tab-fixtures'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'

const QUERY_TAB = queryTab('query-1', 'Query 1')
const QUERY_SQL = 'SELECT id\nFROM orders'

const ANSWERED_CHAT = makeChatSnapshot({
  chat: 'chat-answered',
  title: 'Orders without an invoice',
  transcript: {
    exchanges: [
      {
        question: 'Which orders have no invoice?',
        turns: [{ kind: 'assistantText', text: '**37 orders** have no `invoice` row.\n\nDetails' }],
      },
    ],
  },
})

function suggestionTexts(): (string | null)[] {
  return screen.getAllByTestId('ai-suggestion-chip').map((chip) => chip.textContent)
}

beforeEach(() => {
  resetAssistantStore()
  resetWorkspaceStore()
  useQueryStore.setState({ tabs: {} })
  seedConnectionSession(TEST_CONNECTION_ID, { chats: [ANSWERED_CHAT, makeChatSnapshot()] })
})

describe('NewChatHome', () => {
  it('asks about the database, then attaches the open query when a tab has SQL', async () => {
    const user = userEvent.setup()
    render(<NewChatHome connectionId={TEST_CONNECTION_ID} connectionLabel="Commerce" />)
    expect(
      screen.getByRole('heading', { name: 'What do you want to know about Commerce?' })
    ).toBeInTheDocument()
    expect(suggestionTexts()[0]).toBe('What is in this database?')

    act(() => {
      useQueryStore.getState().setContent(QUERY_TAB.id, QUERY_SQL)
      useWorkspaceStore.setState({
        tabsByConnection: { [TEST_CONNECTION_ID]: [QUERY_TAB] },
        activeTabByConnection: { [TEST_CONNECTION_ID]: QUERY_TAB.id },
      })
    })
    expect(suggestionTexts()).toEqual([
      'Explain Query 1',
      'Find problems in Query 1',
      'Make Query 1 faster',
    ])
    await user.click(screen.getByRole('button', { name: 'Explain Query 1' }))

    const state = useAssistantStore.getState()
    const attachment = state.pendingAttachments[TEST_CONNECTION_ID]
    expect(state.drafts[TEST_CONNECTION_ID]).toBe('Explain Query 1')
    expect(state.pane.composerFocusConnection).toBe(TEST_CONNECTION_ID)
    expect(attachment.sql).toBe(QUERY_SQL)
    expect(
      attachmentDiffStatus({
        attachment: attachment,
        editorContent: QUERY_SQL,
        activeTabId: QUERY_TAB.id,
      })
    ).toBe('available')
  })

  it('opens an earlier chat, shown with the first line of its answer', async () => {
    const user = userEvent.setup()
    render(<NewChatHome connectionId={TEST_CONNECTION_ID} connectionLabel="Commerce" />)
    const chat = screen.getByTestId('ai-chat-option')
    expect(chat).toHaveTextContent('Orders without an invoice37 orders have no invoice row.')
    await user.click(screen.getByRole('button', { name: /^Orders without an invoice/ }))
    expect(useAssistantStore.getState().connections[TEST_CONNECTION_ID].selectedChatId).toBe(
      ANSWERED_CHAT.chat
    )
  })
})
