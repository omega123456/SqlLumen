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
import { resetChromeScrollPositions, waitForAnimationsToFinish } from './helpers'
import type { ThemeName } from '../helpers'
import { DIFF_ATTACHED_CONTEXT } from './scenarios.fixtures'

export async function captureHistoryFavoritesTabSplitPanelLayout(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await connectToSample(page)
  // The history tab is auto-created when a connection opens; activate it from the rail.
  const historyTab = activePinnedTab(page, 'history')
  await expect(historyTab).toBeVisible({ timeout: APP_READY_MS })
  await historyTab.click()
  await expect(page.getByTestId('history-tab')).toBeVisible({ timeout: APP_READY_MS })
  // Wait for the filter panel and history table to render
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
  // Open favourites panel in the sidebar
  await page.getByTestId('favourites-toggle').click()
  await expect(page.getByTestId('favourites-view')).toBeVisible({ timeout: APP_READY_MS })
  // Click the "New Snippet" button to open the create dialog
  await page.getByTestId('favourites-new-snippet').click()
  await expect(page.getByTestId('favorite-dialog')).toBeVisible({ timeout: APP_READY_MS })
  // Blur any focused element for stable screenshot
  await page.evaluate(() => {
    const el = document.activeElement
    if (el && el instanceof HTMLElement) el.blur()
  })
  await dismissAllToasts(page)
  // resetChromeScrollPositions targets object-browser-scroll which is
  // hidden when the favourites panel replaces the object browser.
  // Reset the window scroll only since this test uses structural assertions.
  await page.evaluate(() => window.scrollTo(0, 0))
  // Structural assertions instead of screenshot comparison.
  // This dialog's pixel rendering is non-deterministic under parallel
  // worker load (sub-pixel anti-aliasing, border compositing, portal
  // positioning all shift by 988–1990 pixels depending on CPU/GPU
  // contention). Structural assertions verify the same intent — the
  // dialog is correctly laid out with all expected fields — without
  // any pixel comparison.
  const panel = page.getByTestId('favorite-dialog-panel')
  await expect(panel).toBeVisible()
  // Title
  await expect(panel.locator('h2')).toHaveText('New favorite')
  // Fields: Name, SQL, Scope, Category, Description
  await expect(panel.getByTestId('favorite-name-input')).toBeVisible()
  await expect(panel.getByTestId('favorite-sql-input')).toBeVisible()
  await expect(panel.getByTestId('favorite-scope-dropdown')).toBeVisible()
  await expect(panel.getByTestId('favorite-category-input')).toBeVisible()
  await expect(panel.getByTestId('favorite-description-input')).toBeVisible()
  // Action buttons
  await expect(panel.getByTestId('favorite-dialog-cancel')).toHaveText('Cancel')
  await expect(panel.getByTestId('favorite-dialog-save')).toHaveText('Save')
  await expect(panel.getByTestId('favorite-dialog-save')).toBeDisabled()
}

export async function captureSettingsDialogAISection(page: Page, theme: ThemeName): Promise<void> {
  await page.getByTestId('settings-button').click()
  await expect(page.getByTestId('settings-dialog')).toBeVisible({ timeout: APP_READY_MS })
  await page.getByTestId('settings-nav-ai').click()
  await expect(page.getByTestId('settings-ai')).toBeVisible({ timeout: APP_READY_MS })
  await page.evaluate(() => {
    const el = document.activeElement
    if (el && el instanceof HTMLElement) el.blur()
  })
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

  // Send a message and wait for streaming to finish
  const textarea = page.getByTestId('ai-chat-textarea')
  await textarea.fill('How do I select active users?')
  await page.getByTestId('ai-send-button').click()

  // Wait for the assistant message to finish streaming
  await expect(page.getByTestId('ai-message-assistant')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('ai-message-assistant')).toContainText(
    'This query filters for active users',
    { timeout: APP_READY_MS }
  )

  // Blur any focused element for stable screenshot
  await page.evaluate(() => {
    const el = document.activeElement
    if (el && el instanceof HTMLElement) el.blur()
  })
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
  // Blur any focused element for stable screenshot
  await page.evaluate(() => {
    const el = document.activeElement
    if (el && el instanceof HTMLElement) el.blur()
  })
  await expect(page.getByTestId('ai-workspace-rail')).toHaveScreenshot(
    `ai-workspace-rail-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureDiffOverlayAIProposedSQLChangeReview(
  page: Page,
  theme: ThemeName
): Promise<void> {
  const queryTabId = await openQueryEditorTab(page)
  await enableAiViaStore(page)

  const attachedContext = DIFF_ATTACHED_CONTEXT
  // Set SQL content in the editor and attached context on the AI store so the Diff button appears
  await setActiveQueryContent(page, 'SELECT * FROM users;')
  await callWindowStore(page, {
    storeName: '__aiStore__',
    action: 'setAttachedContext',
    args: [queryTabId, attachedContext],
  })

  // Open AI panel
  await expect(page.getByTestId('ai-sidebar-expand')).toBeVisible({ timeout: APP_READY_MS })
  await page.getByTestId('ai-sidebar-expand').click()
  await expect(page.getByTestId('ai-panel')).toBeVisible({ timeout: APP_READY_MS })

  // Send a message and wait for the response with SQL
  const textarea = page.getByTestId('ai-chat-textarea')
  await textarea.fill('How do I select active users?')
  await page.getByTestId('ai-send-button').click()

  // Wait for the assistant message to finish streaming (contains SQL code block)
  await expect(page.getByTestId('ai-message-assistant')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('ai-message-assistant')).toContainText(
    'This query filters for active users',
    { timeout: APP_READY_MS }
  )

  // The sendMessage flow clears attachedContext after capturing it. Re-set it
  // so the Diff button becomes visible on the assistant's code block.
  await callWindowStore(page, {
    storeName: '__aiStore__',
    action: 'setAttachedContext',
    args: [queryTabId, attachedContext],
  })

  // Click the Diff button on the code block
  const diffButton = page.getByTestId('ai-code-diff-button')
  await expect(diffButton).toBeVisible({ timeout: APP_READY_MS })
  await diffButton.click()

  // Wait for the diff overlay to appear
  await expect(page.getByTestId('diff-overlay')).toBeVisible({ timeout: APP_READY_MS })

  // Blur any focused element for stable screenshot
  await page.evaluate(() => {
    const el = document.activeElement
    if (el && el instanceof HTMLElement) el.blur()
  })
  await resetChromeScrollPositions(page)
  await expect(page.getByTestId('diff-overlay')).toHaveScreenshot(`diff-overlay-${theme}.png`, {
    animations: 'disabled',
  })

  // Close dismisses the overlay when no per-hunk accepts were made
  await page.getByTestId('diff-close-button').click()
}

export async function captureDateTimePickerFormViewCalendarPopupOpen(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await openTableDataTab(page)

  // Switch to form view
  await page.getByTestId('view-mode-form').click()
  await expect(page.getByTestId('table-data-form-view')).toBeVisible({
    timeout: APP_READY_MS,
  })

  // Dismiss any lingering toasts before interaction
  await dismissAllToasts(page)

  // Click calendar button for created_at field
  const calendarBtn = page.getByTestId('calendar-btn-created_at')
  await expect(calendarBtn).toBeVisible({ timeout: APP_READY_MS })
  await calendarBtn.click()

  // Wait for picker popup to be fully visible
  await expect(page.getByTestId('date-time-picker-popup')).toBeVisible({
    timeout: APP_READY_MS,
  })
  await waitForAnimationsToFinish(page.getByTestId('date-time-picker-popup'))

  // Dismiss any new toasts
  await dismissAllToasts(page)

  // Reset scroll positions for stable screenshots
  await resetChromeScrollPositions(page)

  // Full viewport screenshot — popup is a portal on body with position:fixed
  await expect(page).toHaveScreenshot(`date-picker-form-view-${theme}.png`, {
    animations: 'disabled',
  })

  // Close picker
  await page.keyboard.press('Escape')
}
