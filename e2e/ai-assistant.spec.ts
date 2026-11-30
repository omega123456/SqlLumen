import { test, expect, type Page } from '@playwright/test'
import {
  APP_READY_MS,
  deleteWindowGlobal,
  enableAiViaStore,
  readWindowStore,
  setWindowGlobal,
  waitForApp,
} from './helpers'
import { openQueryEditorTab } from './query-editor-helpers'

const EXPECTED_SUGGESTION_CHIPS = [
  'Explain query',
  'Optimize for speed',
  'Generate a JOIN',
  'Find potential issues',
]

async function openAiPanel(page: Page) {
  await enableAiViaStore(page)
  await expect(page.getByTestId('ai-sidebar-expand')).toBeVisible({ timeout: APP_READY_MS })
  await page.getByTestId('ai-sidebar-expand').click()
  await expect(aiPanel(page)).toBeVisible({ timeout: APP_READY_MS })
}

async function readFirstAiTabPanelOpen(page: Page): Promise<boolean | undefined> {
  const aiState = await readWindowStore<{ tabs: Record<string, { isPanelOpen: boolean }> }>(
    page,
    '__aiStore__'
  )
  const tabIds = Object.keys(aiState.tabs)
  return tabIds.length > 0 ? aiState.tabs[tabIds[0]].isPanelOpen : undefined
}

function aiPanel(page: Page) {
  return page.getByTestId('ai-panel')
}

test.describe('AI Assistant', () => {
  test.beforeEach(async ({ page }) => {
    await waitForApp(page)
  })

  test('AI panel toggle — enabling AI shows workspace rail, clicking opens panel', async ({
    page,
  }) => {
    await openQueryEditorTab(page)

    await expect(page.getByTestId('ai-sidebar-expand')).toBeHidden()

    await enableAiViaStore(page)

    await expect(page.getByTestId('ai-sidebar-expand')).toBeVisible({ timeout: APP_READY_MS })

    await page.getByTestId('ai-sidebar-expand').click()
    await expect(aiPanel(page)).toBeVisible({ timeout: APP_READY_MS })
    await expect(aiPanel(page).getByTestId('ai-panel-header')).toBeVisible()
    await expect(aiPanel(page).getByTestId('ai-chat-messages')).toBeVisible()
    await expect(aiPanel(page).getByTestId('ai-chat-input')).toBeVisible()
  })

  test('Welcome state — shows welcome message and suggestion chips', async ({ page }) => {
    await openQueryEditorTab(page)
    await openAiPanel(page)

    await expect(aiPanel(page).getByTestId('ai-welcome-state')).toBeVisible({
      timeout: APP_READY_MS,
    })
    await expect(page.getByText('Ask AI about your SQL')).toBeVisible()
    await expect(page.getByText('Get help writing, explaining,')).toBeVisible()

    const chips = aiPanel(page).getByTestId('ai-suggestion-chip')
    await expect(chips).toHaveText(EXPECTED_SUGGESTION_CHIPS)
  })

  test('Sending a message — AI responds with mock streaming', async ({ page }) => {
    await openQueryEditorTab(page)
    await openAiPanel(page)

    const textarea = aiPanel(page).getByTestId('ai-chat-textarea')
    await textarea.fill('How do I select active users?')
    await aiPanel(page).getByTestId('ai-send-button').click()

    await expect(aiPanel(page).getByTestId('ai-message-user')).toBeVisible({
      timeout: APP_READY_MS,
    })
    await expect(aiPanel(page).getByTestId('ai-message-user')).toContainText(
      'How do I select active users?'
    )

    await expect(aiPanel(page).getByTestId('ai-message-assistant')).toBeVisible({
      timeout: APP_READY_MS,
    })
    await expect(aiPanel(page).getByTestId('ai-message-assistant')).toContainText(
      'This query filters for active users',
      { timeout: APP_READY_MS }
    )

    await expect(aiPanel(page).getByTestId('ai-welcome-state')).toBeHidden()
  })

  test('Suggestion chips — clicking fills textarea', async ({ page }) => {
    await openQueryEditorTab(page)
    await openAiPanel(page)

    const firstChip = aiPanel(page).getByTestId('ai-suggestion-chip').first()
    await firstChip.click()

    const textarea = aiPanel(page).getByTestId('ai-chat-textarea')
    await expect(textarea).toHaveValue('Explain this query step by step', {
      timeout: APP_READY_MS,
    })
  })

  test('Panel close — clicking X closes the AI panel', async ({ page }) => {
    await openQueryEditorTab(page)
    await openAiPanel(page)

    await expect(aiPanel(page)).toBeVisible()

    await aiPanel(page).getByTestId('ai-close-button').click()

    await expect.poll(() => readFirstAiTabPanelOpen(page), { timeout: APP_READY_MS }).toBe(false)
  })

  test('Clear conversation — resets to welcome state', async ({ page }) => {
    await openQueryEditorTab(page)
    await openAiPanel(page)

    const textarea = aiPanel(page).getByTestId('ai-chat-textarea')
    await textarea.fill('Hello AI')
    await aiPanel(page).getByTestId('ai-send-button').click()

    await expect(aiPanel(page).getByTestId('ai-message-assistant')).toBeVisible({
      timeout: APP_READY_MS,
    })
    await expect(aiPanel(page).getByTestId('ai-message-assistant')).toContainText(
      'This query filters for active users',
      { timeout: APP_READY_MS }
    )

    await aiPanel(page).getByTestId('ai-clear-button').click()

    await expect(aiPanel(page).getByTestId('ai-welcome-state')).toBeVisible({
      timeout: APP_READY_MS,
    })
    await expect(aiPanel(page).getByTestId('ai-message-user')).toBeHidden()
    await expect(aiPanel(page).getByTestId('ai-message-assistant')).toBeHidden()
  })

  test('Error state — shows error banner when AI endpoint is unreachable', async ({ page }) => {
    await openQueryEditorTab(page)
    await openAiPanel(page)

    await setWindowGlobal(page, '__mockAiError__', true)

    const textarea = aiPanel(page).getByTestId('ai-chat-textarea')
    await textarea.fill('Test error handling')
    await aiPanel(page).getByTestId('ai-send-button').click()

    await expect(aiPanel(page).getByTestId('ai-error-banner')).toBeVisible({
      timeout: APP_READY_MS,
    })
    await expect(aiPanel(page).getByTestId('ai-error-banner')).toContainText('Connection refused')

    await deleteWindowGlobal(page, '__mockAiError__')
  })

  test('Thinking block — AI response with reasoning shows ThinkingBlock', async ({ page }) => {
    await openQueryEditorTab(page)
    await openAiPanel(page)

    await setWindowGlobal(page, '__mockAiThinking__', true)

    const textarea = aiPanel(page).getByTestId('ai-chat-textarea')
    await textarea.fill('Explain the users table')
    await aiPanel(page).getByTestId('ai-send-button').click()

    await expect(aiPanel(page).getByTestId('thinking-block')).toBeVisible({ timeout: APP_READY_MS })

    await expect(aiPanel(page).getByTestId('ai-message-assistant')).toContainText(
      'This query filters for active users',
      { timeout: APP_READY_MS }
    )

    await expect(aiPanel(page).getByTestId('thinking-block-header')).toContainText('Reasoning')

    await deleteWindowGlobal(page, '__mockAiThinking__')
  })

  test('Schema retrieval — a message that triggers semantic search is answered without error', async ({
    page,
  }) => {
    await openQueryEditorTab(page)
    await openAiPanel(page)

    const textarea = aiPanel(page).getByTestId('ai-chat-textarea')
    await textarea.fill('Show me all users')
    await aiPanel(page).getByTestId('ai-send-button').click()

    await expect(aiPanel(page).getByTestId('ai-message-assistant')).toBeVisible({
      timeout: APP_READY_MS,
    })

    await expect(aiPanel(page).getByTestId('ai-message-user')).toContainText('Show me all users')
    await expect(aiPanel(page).getByTestId('ai-error-banner')).toBeHidden()
  })

  test('Multi-turn conversation — second turn retrieves context from prior turn', async ({
    page,
  }) => {
    await openQueryEditorTab(page)
    await openAiPanel(page)

    const textarea = aiPanel(page).getByTestId('ai-chat-textarea')
    await textarea.fill('Show me all orders')
    await aiPanel(page).getByTestId('ai-send-button').click()

    await expect(aiPanel(page).getByTestId('ai-message-assistant').first()).toBeVisible({
      timeout: APP_READY_MS,
    })
    await expect(aiPanel(page).getByTestId('ai-message-assistant').first()).toContainText(
      'This query filters for active users',
      { timeout: APP_READY_MS }
    )

    await textarea.fill('Add the customer name to that query')
    await aiPanel(page).getByTestId('ai-send-button').click()

    await expect(aiPanel(page).getByTestId('ai-message-assistant').nth(1)).toBeVisible({
      timeout: APP_READY_MS,
    })
    await expect(aiPanel(page).getByTestId('ai-message-assistant').nth(1)).toContainText(
      'This query filters for active users',
      { timeout: APP_READY_MS }
    )

    await expect(aiPanel(page).getByTestId('ai-error-banner')).toBeHidden()

    const userMessages = aiPanel(page).getByTestId('ai-message-user')
    await expect(userMessages).toContainText(['Show me all orders', 'Add the customer name'])
  })
})
