import { test, expect, type Page } from '@playwright/test'
import {
  APP_READY_MS,
  callWindowStore,
  connectToSample,
  enableAiViaStore,
  readWindowStore,
  setWindowGlobal,
  setWindowStoreState,
  waitForApp,
} from './helpers'
import {
  AI_ASSISTANT_E2E,
  AI_SKILLS_E2E,
  STREAM_STAGES,
  contextChanged,
  streamingAnswer,
} from './ai-assistant.fixtures'

const READER_WHEEL_DELTA_PX = 10_000

function aiPanel(page: Page) {
  return page.getByTestId('ai-panel')
}

async function openAssistant(page: Page) {
  await connectToSample(page)
  await enableAiViaStore(page)
  await page.getByTestId('ai-sidebar-expand').click()
  await expect(aiPanel(page)).toBeVisible({ timeout: APP_READY_MS })
  await expect(aiPanel(page).getByTestId('ai-chat-selector-trigger')).toHaveAccessibleName(
    /New chat/
  )
}

function stepsToggle(page: Page) {
  return aiPanel(page).getByTestId('ai-steps-toggle')
}

async function ask(page: Page, question: string) {
  await aiPanel(page).getByTestId('ai-chat-textarea').fill(question)
  await aiPanel(page).getByTestId('ai-send-button').click()
}

async function emitAssistantEvent(page: Page, event: ReturnType<typeof contextChanged>) {
  await page.evaluate(
    (assistantEvent) =>
      window.__TAURI_INTERNALS__?.invoke('plugin:event|emit', {
        event: 'assistant-event',
        payload: assistantEvent,
      }),
    event
  )
}

async function allowReads(page: Page) {
  const accessMode = aiPanel(page).getByTestId('ai-access-mode')
  await expect(accessMode).toHaveText(AI_ASSISTANT_E2E.readsOffLabel)
  await accessMode.click()
  await page.getByRole('option', { name: AI_ASSISTANT_E2E.askFirstOption, exact: true }).click()
  await expect(accessMode).toHaveText(AI_ASSISTANT_E2E.askFirstLabel)
}

test.describe('AI Assistant', () => {
  test.beforeEach(async ({ page }) => {
    await waitForApp(page)
  })

  test('the connection pane answers from schema evidence on a non-query tab', async ({ page }) => {
    await openAssistant(page)
    await expect(page.getByRole('region', { name: AI_ASSISTANT_E2E.panelName })).toBeVisible()
    await expect(page.getByTestId('ai-workspace-rail')).toBeHidden()

    await ask(page, AI_ASSISTANT_E2E.question)

    await expect(aiPanel(page).getByTestId('ai-message-user')).toHaveText(AI_ASSISTANT_E2E.question)
    await expect(aiPanel(page).getByTestId('ai-message-assistant')).toContainText(
      AI_ASSISTANT_E2E.answerFragment
    )
    await expect(stepsToggle(page)).toHaveText(AI_ASSISTANT_E2E.schemaOnlySummary)
    await stepsToggle(page).click()
    await expect(aiPanel(page).getByTestId('ai-tool-evidence')).toHaveText(
      AI_ASSISTANT_E2E.inspectedEvidence
    )
    await expect(aiPanel(page).getByTestId('ai-code-copy-button')).toBeVisible()
    await expect(aiPanel(page).getByTestId('ai-code-diff-button')).toBeHidden()
    await expect(aiPanel(page).getByTestId('ai-chat-selector-trigger')).toHaveAccessibleName(
      new RegExp(`Assistant, chat: ${AI_ASSISTANT_E2E.question.replace('?', '')}`)
    )
    const contextMeter = aiPanel(page).getByTestId('ai-context-meter')
    await expect(contextMeter).toHaveAccessibleName(AI_ASSISTANT_E2E.contextName)
    await contextMeter.click()
    await expect(aiPanel(page).getByTestId('ai-context-panel')).toHaveText(
      AI_ASSISTANT_E2E.contextPanel
    )
    await page.keyboard.press('Escape')
    await expect(aiPanel(page).getByTestId('ai-context-panel')).toBeHidden()

    const reasoning = aiPanel(page).getByTestId('ai-reasoning')
    await expect(reasoning).toHaveText('Medium')
    await reasoning.click()
    await page.getByRole('option', { name: 'High', exact: true }).click()
    await expect(reasoning).toHaveText('High')
  })

  test('follows a growing answer unless the reader scrolls up', async ({ page }) => {
    await openAssistant(page)
    const store = await readWindowStore<{
      connections: Record<string, { selectedChatId: string; snapshot: { session: string } }>
    }>(page, '__aiStore__')
    const { selectedChatId, snapshot } = Object.values(store.connections)[0]
    const log = aiPanel(page).getByRole('log')
    const cursor = log.getByTestId('ai-streaming-cursor')
    const stream = async (text: string) => {
      await setWindowStoreState(page, '__aiStore__', streamingAnswer(selectedChatId, text))
      await expect(log.getByTestId('ai-message-assistant')).toHaveText(text)
    }
    const readerScrolls = async (deltaY: number) => {
      await log.hover()
      await page.mouse.wheel(0, deltaY)
    }
    const scrollHandlersSettle = () =>
      page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)))
      )

    await stream(STREAM_STAGES.initial)
    await expect(cursor).toBeInViewport({ ratio: 1 })
    await stream(STREAM_STAGES.growing)
    await expect(cursor).toBeInViewport({ ratio: 1 })

    await readerScrolls(-READER_WHEEL_DELTA_PX)
    await expect(cursor).not.toBeInViewport()
    await stream(STREAM_STAGES.paused)
    await expect(log).toHaveJSProperty('scrollTop', 0)

    await emitAssistantEvent(page, contextChanged(snapshot.session, selectedChatId))
    await expect(aiPanel(page).getByTestId('ai-context-meter')).toHaveAccessibleName(
      AI_ASSISTANT_E2E.changedContextName
    )
    await scrollHandlersSettle()
    await expect(log).toHaveJSProperty('scrollTop', 0)

    await readerScrolls(READER_WHEEL_DELTA_PX)
    await expect(cursor).toBeInViewport({ ratio: 1 })
    await scrollHandlersSettle()
    await stream(STREAM_STAGES.resumed)
    await expect(cursor).toBeInViewport({ ratio: 1 })
  })

  test('a failed turn keeps the question and offers a fresh retry in the dock', async ({
    page,
  }) => {
    await openAssistant(page)
    await setWindowGlobal(page, '__mockAiError__', true)

    await ask(page, AI_ASSISTANT_E2E.question)

    const outcome = aiPanel(page).getByTestId('ai-turn-outcome')
    await expect(outcome).toContainText(AI_ASSISTANT_E2E.errorFragment)
    await expect(outcome.getByTestId('ai-error-retry-button')).toBeVisible()
    await expect(aiPanel(page).getByTestId('ai-message-user')).toHaveText(AI_ASSISTANT_E2E.question)
  })

  test('a reviewed read runs once after approval and not at all after rejection', async ({
    page,
  }) => {
    await openAssistant(page)
    await allowReads(page)
    await setWindowGlobal(page, '__mockAiGroupedSteps__', true)

    await ask(page, AI_ASSISTANT_E2E.readQuestion)
    const review = aiPanel(page).getByRole('region', { name: 'Decision needed' })
    await expect(review).toContainText(AI_ASSISTANT_E2E.decisionTitle)
    await expect(review.getByRole('list', { name: 'Bound values in order' })).toContainText(
      AI_ASSISTANT_E2E.boundValue
    )
    await review.getByTestId('ai-approve-once').click()
    await expect(aiPanel(page).getByTestId('ai-message-assistant')).toContainText(
      AI_ASSISTANT_E2E.readAnswerFragment
    )
    await expect(review).toHaveCount(0)
    const steps = stepsToggle(page)
    await expect(steps).toHaveText(AI_ASSISTANT_E2E.groupedSteps)
    await expect(steps).toHaveAttribute('aria-expanded', 'false')
    await steps.click()
    await expect(steps).toHaveAttribute('aria-expanded', 'true')
    const group = aiPanel(page).getByTestId('ai-steps-group')
    await expect(group.getByText(AI_ASSISTANT_E2E.inspectedEvidence)).toBeVisible()
    await group.getByRole('button', { name: AI_ASSISTANT_E2E.readRow }).click()
    const sql = group.getByTestId('ai-query-step-sql')
    await expect(sql.getByRole('list', { name: 'Bound values in order' })).toContainText(
      AI_ASSISTANT_E2E.boundValue
    )
    await steps.click()
    await expect(steps).toHaveAttribute('aria-expanded', 'false')

    await ask(page, AI_ASSISTANT_E2E.readQuestion)
    await aiPanel(page).getByTestId('ai-reject').click()
    const rejectedSteps = stepsToggle(page).last()
    await expect(rejectedSteps).toHaveText(AI_ASSISTANT_E2E.rejectedGroupedSteps)
    await expect(rejectedSteps).toHaveAttribute('aria-expanded', 'false')
    await rejectedSteps.click()
    await expect(aiPanel(page).getByTestId('ai-tool-evidence').last()).toContainText(
      AI_ASSISTANT_E2E.rejectedReadRow
    )
  })

  test('an auto-read that times out can run once more only with approval', async ({ page }) => {
    await openAssistant(page)
    const panel = aiPanel(page)
    const access = panel.getByTestId('ai-access-mode')
    await access.click()
    await page.getByRole('option', { name: AI_ASSISTANT_E2E.autoReadOption, exact: true }).click()
    await expect(access).toHaveText(AI_ASSISTANT_E2E.autoReadLabel)
    await setWindowGlobal(page, '__mockAiGroupedSteps__', true)
    await setWindowGlobal(page, '__mockAiReadExtension__', true)

    await ask(page, AI_ASSISTANT_E2E.readQuestion)
    const group = panel.getByTestId('ai-steps-group')
    const toggle = group.getByTestId('ai-steps-toggle')
    const review = panel.getByRole('region', { name: 'Decision needed' })
    await expect(toggle).toContainText(AI_ASSISTANT_E2E.waitingForApproval)
    await expect(review).toContainText(AI_ASSISTANT_E2E.extensionHeading)
    await expect(panel.getByTestId('ai-message-assistant')).toBeHidden()
    await review.getByRole('button', { name: AI_ASSISTANT_E2E.extensionAccept }).click()

    await expect(panel.getByTestId('ai-message-assistant')).toContainText(
      AI_ASSISTANT_E2E.readAnswerFragment
    )
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await toggle.click()
    const readRows = group.getByTestId('ai-tool-evidence').filter({ hasText: 'Read ' })
    await expect(readRows).toHaveText([
      AI_ASSISTANT_E2E.timedOutReadRow,
      AI_ASSISTANT_E2E.extendedReadRow,
    ])
  })

  test('reasoning stays collapsed and expandable in history after the turn finishes', async ({
    page,
  }) => {
    await openAssistant(page)
    await setWindowGlobal(page, '__mockAiThinking__', true)

    await ask(page, AI_ASSISTANT_E2E.question)

    await expect(aiPanel(page).getByTestId('ai-message-assistant').last()).toContainText(
      AI_ASSISTANT_E2E.answerFragment
    )
    await stepsToggle(page).click()
    const thought = aiPanel(page).getByTestId('ai-thought').first()
    await expect(thought.getByRole('paragraph')).toBeHidden()
    await thought.getByRole('button').click()
    await expect(thought.getByRole('paragraph')).toContainText(AI_ASSISTANT_E2E.thinkingFragment)
  })

  test('activity shows a running read, a failed stop stays visible, and stop retries', async ({
    page,
  }) => {
    await openAssistant(page)
    await allowReads(page)
    await setWindowGlobal(page, '__mockAiHoldRead__', true)
    await setWindowGlobal(page, '__mockAiStopFails__', true)
    await ask(page, AI_ASSISTANT_E2E.readQuestion)
    await aiPanel(page).getByTestId('ai-approve-once').click()
    const dock = aiPanel(page).getByTestId('ai-dock')
    await dock.getByRole('button', { name: AI_ASSISTANT_E2E.runningRead, exact: true }).click()
    await expect(dock.getByTestId('ai-review-sql')).toContainText('SELECT')

    const entry = page.getByTestId('status-bar-assistant-activity')
    await expect(entry).toContainText(AI_ASSISTANT_E2E.runningLabel)
    await entry.click()
    const activity = page.getByTestId('ai-activity-panel')
    await activity.getByTestId('ai-stop-operation').click()
    await expect(activity.getByTestId('ai-activity-item')).toContainText(
      AI_ASSISTANT_E2E.stopFailedLabel
    )

    await setWindowGlobal(page, '__mockAiStopFails__', false)
    await activity.getByTestId('ai-stop-operation').click()
    await expect(activity.getByTestId('ai-activity-notice')).toContainText(
      AI_ASSISTANT_E2E.emptyActivityLabel
    )
    await page.keyboard.press('Escape')
    await expect(activity).toBeHidden()
    await stepsToggle(page).click()
    await expect(aiPanel(page).getByTestId('ai-tool-evidence').last()).toHaveText(
      AI_ASSISTANT_E2E.stoppedEvidence
    )
  })

  test('a running external call stays in the step list and stops from the dock', async ({
    page,
  }) => {
    await page.clock.install()
    await openAssistant(page)
    await setWindowGlobal(page, '__mockAiGroupedSteps__', true)
    await setWindowGlobal(page, '__mockAiHoldRemoteCall__', true)
    await ask(page, AI_ASSISTANT_E2E.question)

    const group = aiPanel(page).getByTestId('ai-steps-group')
    const remoteRow = group.getByTestId('ai-tool-evidence').last()
    await expect(remoteRow).toContainText('running')
    await expect(group.getByTestId('ai-steps-toggle')).toHaveAttribute('aria-expanded', 'true')
    await expect(aiPanel(page).getByTestId('ai-steps-group')).toHaveCount(1)
    await page.clock.fastForward(AI_ASSISTANT_E2E.remoteRevealAfterMs)
    await aiPanel(page)
      .getByTestId('ai-dock')
      .getByRole('button', { name: AI_ASSISTANT_E2E.remoteStop })
      .click()

    const toggle = group.getByTestId('ai-steps-toggle')
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await toggle.click()
    await expect(group.getByTestId('ai-tool-evidence').last()).toHaveText(
      AI_ASSISTANT_E2E.remoteStoppedEvidence
    )
  })

  test('large results show only the normal tool description', async ({ page }) => {
    await openAssistant(page)
    await setWindowGlobal(page, '__mockAiDocument__', true)

    await ask(page, AI_ASSISTANT_E2E.question)

    await expect(aiPanel(page).getByTestId('ai-message-assistant')).toBeVisible()
    await stepsToggle(page).click()
    await expect(aiPanel(page).getByTestId('ai-tool-evidence').last()).toHaveText(
      AI_ASSISTANT_E2E.documentEvidence
    )
  })

  test('deleting a chat returns focus to the chat selector', async ({ page }) => {
    await openAssistant(page)
    await aiPanel(page).getByTestId('ai-new-chat').click()
    await aiPanel(page).getByTestId('ai-chat-selector-trigger').click()
    await expect(aiPanel(page).getByTestId('ai-chat-option')).toHaveCount(AI_ASSISTANT_E2E.twoChats)

    await aiPanel(page).getByTestId('ai-chat-delete').last().click()

    await expect(aiPanel(page).getByTestId('ai-chat-selector-trigger')).toBeFocused()
    await aiPanel(page).getByTestId('ai-chat-selector-trigger').click()
    await expect(aiPanel(page).getByTestId('ai-chat-option')).toHaveCount(1)
  })

  test('the narrow drawer keeps the draft and restores focus to the rail', async ({ page }) => {
    await page.setViewportSize(AI_ASSISTANT_E2E.narrowViewport)
    await openAssistant(page)
    await expect(page.getByTestId('ai-assistant-drawer')).toBeVisible()
    await expect(aiPanel(page).getByTestId('ai-chat-textarea')).toBeFocused()
    await aiPanel(page).getByTestId('ai-chat-textarea').fill(AI_ASSISTANT_E2E.draft)

    await page.keyboard.press('Escape')

    await expect(page.getByTestId('ai-assistant-drawer')).toBeHidden()
    await expect(page.getByTestId('ai-sidebar-expand')).toBeFocused()
    await page.getByTestId('ai-sidebar-expand').click()
    await expect(aiPanel(page).getByTestId('ai-chat-textarea')).toHaveValue(AI_ASSISTANT_E2E.draft)
  })

  test('a failed MCP sign-in leaves the server disconnected', async ({ page }) => {
    await connectToSample(page)
    await enableAiViaStore(page)
    await setWindowGlobal(page, '__mockMcpSignInFails__', true)
    await callWindowStore(page, {
      storeName: '__settingsStore__',
      action: 'openDialog',
      args: ['ai'],
    })
    await page.getByTestId('settings-nav-ai-tools').click()
    const card = page.getByTestId('mcp-server-card')
    await card.getByRole('button', { expanded: false }).click()
    await card.getByRole('button', { name: 'Sign out' }).click()
    await card.getByRole('button', { name: 'Sign in with browser' }).click()

    await expect(page.getByTestId('mcp-error')).toContainText(AI_ASSISTANT_E2E.signInError)
    await expect(card.getByRole('button', { name: 'Sign in with browser' })).toBeVisible()
  })

  test('a skill picked from the / menu runs as a chip and shows the skill it ran', async ({
    page,
  }) => {
    await openAssistant(page)
    const textarea = aiPanel(page).getByTestId('ai-chat-textarea')

    await textarea.pressSequentially(AI_SKILLS_E2E.menuQuery)
    await expect(aiPanel(page).getByTestId('slash-command-item-check-naming')).toHaveAttribute(
      'aria-selected',
      'true'
    )
    await textarea.press('Enter')
    await expect(aiPanel(page).getByTestId('ai-command-chip')).toContainText(AI_SKILLS_E2E.chip)
    await textarea.fill(AI_SKILLS_E2E.skillArguments)
    await textarea.press('Enter')

    await expect(aiPanel(page).getByTestId('ai-chat-messages')).toHaveAttribute(
      'aria-busy',
      'false'
    )
    await expect(aiPanel(page).getByTestId('ai-user-skill-bubble')).toHaveText(
      AI_SKILLS_E2E.userBubble
    )
    await stepsToggle(page).click()
    const skillRun = aiPanel(page).getByTestId('ai-skill-run')
    await expect(skillRun).toContainText(AI_SKILLS_E2E.ranSkill)
    await skillRun.getByRole('button').click()
    await expect(skillRun).toContainText(AI_SKILLS_E2E.skillBody)
    await expect(aiPanel(page).getByTestId('ai-command-chip')).toBeHidden()
  })
})
