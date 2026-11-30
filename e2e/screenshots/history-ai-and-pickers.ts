import { expect, type Page } from '@playwright/test'
import {
  APP_READY_MS,
  activePinnedTab,
  callWindowStore,
  connectToSample,
  dismissAllToasts,
  enableAiViaStore,
  openTableDataTab,
} from '../helpers'
import { openQueryEditorTab, setActiveQueryContent } from '../query-editor-helpers'
import { blurActiveElement, resetChromeScrollPositions, waitForAnimationsToFinish } from './helpers'
import type { ThemeName } from '../helpers'
import { DIFF_ATTACHED_CONTEXT } from './scenarios.fixtures'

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

export async function captureAIPanelMessages(page: Page, theme: ThemeName): Promise<void> {
  await openQueryEditorTab(page)
  await enableAiViaStore(page)
  await expect(page.getByTestId('ai-sidebar-expand')).toBeVisible({ timeout: APP_READY_MS })
  await page.getByTestId('ai-sidebar-expand').click()
  await expect(page.getByTestId('ai-panel')).toBeVisible({ timeout: APP_READY_MS })

  const textarea = page.getByTestId('ai-chat-textarea')
  await textarea.fill('How do I select active users?')
  await page.getByTestId('ai-send-button').click()

  await expect(page.getByTestId('ai-message-assistant')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('ai-message-assistant')).toContainText(
    'This query filters for active users',
    { timeout: APP_READY_MS }
  )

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
  await openQueryEditorTab(page)
  await enableAiViaStore(page)
  await expect(page.getByTestId('ai-sidebar-expand')).toBeVisible({ timeout: APP_READY_MS })
  await blurActiveElement(page)
  await expect(page.getByTestId('ai-workspace-rail')).toHaveScreenshot(
    `ai-workspace-rail-${theme}.png`,
    { animations: 'disabled' }
  )
}

async function attachDiffContext(page: Page, queryTabId: string): Promise<void> {
  await callWindowStore(page, {
    storeName: '__aiStore__',
    action: 'setAttachedContext',
    args: [queryTabId, DIFF_ATTACHED_CONTEXT],
  })
}

async function reattachDiffContextClearedBySend(page: Page, queryTabId: string): Promise<void> {
  await attachDiffContext(page, queryTabId)
}

export async function captureDiffOverlayAIProposedSQLChangeReview(
  page: Page,
  theme: ThemeName
): Promise<void> {
  const queryTabId = await openQueryEditorTab(page)
  await enableAiViaStore(page)

  await setActiveQueryContent(page, 'SELECT * FROM users;')
  await attachDiffContext(page, queryTabId)

  await expect(page.getByTestId('ai-sidebar-expand')).toBeVisible({ timeout: APP_READY_MS })
  await page.getByTestId('ai-sidebar-expand').click()
  await expect(page.getByTestId('ai-panel')).toBeVisible({ timeout: APP_READY_MS })

  const textarea = page.getByTestId('ai-chat-textarea')
  await textarea.fill('How do I select active users?')
  await page.getByTestId('ai-send-button').click()

  await expect(page.getByTestId('ai-message-assistant')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('ai-message-assistant')).toContainText(
    'This query filters for active users',
    { timeout: APP_READY_MS }
  )

  await reattachDiffContextClearedBySend(page, queryTabId)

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
