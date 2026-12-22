import { expect, type Page } from '@playwright/test'
import {
  APP_READY_MS,
  SAMPLE_SESSION_ID,
  activePinnedTab,
  connectToSample,
  dismissAllToasts,
  enableAiViaStore,
  mergeWindowStoreState,
  openTableDataTab,
  setWindowGlobal,
  setWindowStoreState,
} from '../helpers'
import { AI_ASSISTANT_E2E } from '../ai-assistant.fixtures'
import { openQueryEditorTab, setActiveQueryContent } from '../query-editor-helpers'
import {
  FIXED_SCREENSHOT_DATE_ISO,
  blurActiveElement,
  resetChromeScrollPositions,
  waitForAnimationsToFinish,
} from './helpers'
import type { ThemeName } from '../helpers'
import {
  AI_PANEL_NEW_CHAT,
  AI_PANEL_READ_QUESTION,
  AI_PANEL_ASK_FIRST_OPTION,
  DIFF_ATTACHED_CONTEXT,
  assistantActivityScenario,
} from './scenarios.fixtures'

export async function captureHistoryFavoritesTabSplitPanelLayout(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await connectToSample(page)
  const historyTab = activePinnedTab(page, 'history')
  await expect(historyTab).toBeVisible({ timeout: APP_READY_MS })
  await historyTab.click()
  await expect(page.getByTestId('history-tab')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('history-filter-panel')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('history-table')).toBeVisible({ timeout: APP_READY_MS })
  await dismissAllToasts(page)
  await resetChromeScrollPositions(page)
  await expect(page.getByTestId('history-tab')).toHaveScreenshot(`history-tab-${theme}.png`, {
    animations: 'disabled',
  })
}

export async function captureFavoriteDialogCreateNew(page: Page): Promise<void> {
  await connectToSample(page)
  await page.getByTestId('favourites-toggle').click()
  await expect(page.getByTestId('favourites-view')).toBeVisible({ timeout: APP_READY_MS })
  await page.getByTestId('favourites-new-snippet').click()
  await expect(page.getByTestId('favorite-dialog')).toBeVisible({ timeout: APP_READY_MS })
  await blurActiveElement(page)
  await dismissAllToasts(page)
  await page.evaluate(() => window.scrollTo(0, 0))
  // Chromium renders this dialog's pixels non-deterministically under parallel worker load.
  const panel = page.getByTestId('favorite-dialog-panel')
  await expect(panel).toBeVisible()
  await expect(panel.locator('h2')).toHaveText('New favorite')
  await expect(panel.getByTestId('favorite-name-input')).toBeVisible()
  await expect(panel.getByTestId('favorite-sql-input')).toBeVisible()
  await expect(panel.getByTestId('favorite-scope-dropdown')).toBeVisible()
  await expect(panel.getByTestId('favorite-category-input')).toBeVisible()
  await expect(panel.getByTestId('favorite-description-input')).toBeVisible()
  await expect(panel.getByTestId('favorite-dialog-cancel')).toHaveText('Cancel')
  await expect(panel.getByTestId('favorite-dialog-save')).toHaveText('Save')
  await expect(panel.getByTestId('favorite-dialog-save')).toBeDisabled()
}

export async function captureSettingsDialogAISection(page: Page, theme: ThemeName): Promise<void> {
  await page.getByTestId('settings-button').click()
  await expect(page.getByTestId('settings-dialog')).toBeVisible({ timeout: APP_READY_MS })
  await page.getByTestId('settings-nav-ai').click()
  await expect(page.getByTestId('settings-ai')).toBeVisible({ timeout: APP_READY_MS })
  await blurActiveElement(page)
  await expect(page.getByTestId('settings-dialog')).toHaveScreenshot(
    `settings-dialog-ai-${theme}.png`,
    { animations: 'disabled' }
  )
}

async function openAssistantPane(page: Page): Promise<void> {
  await expect(page.getByTestId('ai-sidebar-expand')).toBeVisible({ timeout: APP_READY_MS })
  await page.getByTestId('ai-sidebar-expand').click()
  await expect(page.getByTestId('ai-panel')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('ai-chat-selector-trigger')).toHaveAccessibleName(
    new RegExp(AI_PANEL_NEW_CHAT)
  )
}

async function askAssistant(page: Page, question: string): Promise<void> {
  await page.getByTestId('ai-chat-textarea').fill(question)
  await page.getByTestId('ai-send-button').click()
}

export async function captureAIPanelMessages(page: Page, theme: ThemeName): Promise<void> {
  await connectToSample(page)
  await enableAiViaStore(page)
  await openAssistantPane(page)
  await page.getByTestId('ai-access-mode').click()
  await page.getByRole('option', { name: AI_PANEL_ASK_FIRST_OPTION, exact: true }).click()

  await setWindowGlobal(page, '__mockAiGroupedSteps__', true)
  await askAssistant(page, AI_PANEL_READ_QUESTION)
  await page.getByTestId('ai-approve-once').click({ timeout: APP_READY_MS })
  await expect(page.getByTestId('ai-chat-messages')).toHaveAttribute('aria-busy', 'false')
  const steps = page.getByTestId('ai-steps-toggle')
  await expect(steps).toHaveText(AI_ASSISTANT_E2E.groupedSteps)
  await expect(steps).toHaveAttribute('aria-expanded', 'false')

  await dismissAllToasts(page)
  await blurActiveElement(page)
  await resetChromeScrollPositions(page)
  await expect(page.getByTestId('ai-panel')).toHaveScreenshot(
    `ai-panel-with-messages-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureAIWorkspaceRailVisibleWhenAI(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await connectToSample(page)
  await enableAiViaStore(page)
  await expect(page.getByTestId('ai-sidebar-expand')).toBeVisible({ timeout: APP_READY_MS })
  await blurActiveElement(page)
  await expect(page.getByTestId('ai-workspace-rail')).toHaveScreenshot(
    `ai-workspace-rail-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureAssistantActivityFlyout(page: Page, theme: ThemeName): Promise<void> {
  await connectToSample(page)
  await enableAiViaStore(page)
  await expect(page.getByTestId('ai-sidebar-expand')).toBeVisible({ timeout: APP_READY_MS })
  const trigger = page.getByTestId('status-bar-assistant-activity')
  await trigger.click()
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  const flyout = page.getByTestId('ai-activity-panel')
  await expect(flyout.getByTestId('ai-activity-notice')).toContainText('No assistant work')
  const scenario = assistantActivityScenario(
    SAMPLE_SESSION_ID,
    Date.parse(FIXED_SCREENSHOT_DATE_ISO)
  )
  await setWindowStoreState(page, '__aiStore__', scenario)
  await expect(flyout.getByRole('region', { name: 'Needs you' })).toBeVisible()
  await dismissAllToasts(page)
  await expect(flyout).toHaveScreenshot(`assistant-activity-flyout-${theme}.png`, {
    animations: 'disabled',
  })
}

async function attachDiffContext(page: Page, queryTabId: string): Promise<void> {
  await mergeWindowStoreState(page, {
    storeName: '__aiStore__',
    mergeRecords: {
      pendingAttachments: { [SAMPLE_SESSION_ID]: { tabId: queryTabId, ...DIFF_ATTACHED_CONTEXT } },
    },
  })
}

export async function captureDiffOverlayAIProposedSQLChangeReview(
  page: Page,
  theme: ThemeName
): Promise<void> {
  const queryTabId = await openQueryEditorTab(page)
  await enableAiViaStore(page)

  await setActiveQueryContent(page, 'SELECT * FROM users;')
  await openAssistantPane(page)
  await attachDiffContext(page, queryTabId)
  await askAssistant(page, AI_PANEL_READ_QUESTION)

  const diffButton = page.getByTestId('ai-code-diff-button')
  await expect(diffButton).toBeVisible({ timeout: APP_READY_MS })
  await diffButton.click()

  await expect(page.getByTestId('diff-overlay')).toBeVisible({ timeout: APP_READY_MS })

  await blurActiveElement(page)
  await resetChromeScrollPositions(page)
  await expect(page.getByTestId('diff-overlay')).toHaveScreenshot(`diff-overlay-${theme}.png`, {
    animations: 'disabled',
  })

  await page.getByTestId('diff-close-button').click()
}

export async function captureDateTimePickerFormViewCalendarPopupOpen(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await openTableDataTab(page)

  await page.getByTestId('view-mode-form').click()
  await expect(page.getByTestId('table-data-form-view')).toBeVisible({
    timeout: APP_READY_MS,
  })

  await dismissAllToasts(page)

  const calendarBtn = page.getByTestId('calendar-btn-created_at')
  await expect(calendarBtn).toBeVisible({ timeout: APP_READY_MS })
  await calendarBtn.click()

  await expect(page.getByTestId('date-time-picker-popup')).toBeVisible({
    timeout: APP_READY_MS,
  })
  await waitForAnimationsToFinish(page.getByTestId('date-time-picker-popup'))

  await dismissAllToasts(page)

  await resetChromeScrollPositions(page)

  await expect(page).toHaveScreenshot(`date-picker-form-view-${theme}.png`, {
    animations: 'disabled',
  })

  await page.keyboard.press('Escape')
}
