import { test, expect, type Page } from '@playwright/test'
import { APP_READY_MS, deleteWindowGlobal, setWindowGlobal, waitForApp } from './helpers'
import { openQueryEditorTab, setActiveQueryContent } from './query-editor-helpers'

/** Clear the mock query delay. */
async function clearMockQueryDelay(page: Page) {
  if (page.isClosed()) return
  try {
    await deleteWindowGlobal(page, '__mockQueryDelay__')
    await deleteWindowGlobal(page, '__pendingQueryReject__')
  } catch {
    // Context may have been destroyed — non-fatal cleanup.
  }
}

test.describe('Query running indicator', () => {
  test('running indicator appears during delayed query and disappears after completion', async ({
    page,
  }) => {
    await waitForApp(page)
    await openQueryEditorTab(page)
    await setActiveQueryContent(page, 'SELECT * FROM users;')

    await setWindowGlobal(page, '__mockQueryDelay__', 100)

    try {
      // Execute via F9 shortcut (Execute Query button was removed — run is via CodeLens/F9)
      await page.keyboard.press('F9')

      // Assert running indicator components are visible
      await expect(page.getByTestId('running-indicator')).toBeVisible({ timeout: APP_READY_MS })
      await expect(page.getByTestId('running-timer')).toBeVisible()
      await expect(page.getByTestId('cancel-query-button')).toBeVisible()

      // Assert Execute All is NOT visible while running (replaced by RunningIndicator)
      await expect(page.getByTestId('toolbar-execute-all')).not.toBeVisible()

      await expect(page.getByTestId('running-indicator')).not.toBeVisible({ timeout: 5_000 })

      // Execute All should reappear after completion
      await expect(page.getByTestId('toolbar-execute-all')).toBeVisible({ timeout: APP_READY_MS })
    } finally {
      await clearMockQueryDelay(page)
    }
  })

  test('cancel button terminates running query', async ({ page }) => {
    await waitForApp(page)
    await openQueryEditorTab(page)
    await setActiveQueryContent(page, 'SELECT * FROM users;')

    // Set a long delay so the query won't complete naturally
    await setWindowGlobal(page, '__mockQueryDelay__', 10_000)

    try {
      // Execute via F9 shortcut
      await page.keyboard.press('F9')

      // Wait for running indicator to appear
      await expect(page.getByTestId('running-indicator')).toBeVisible({ timeout: APP_READY_MS })

      // Click Cancel
      await page.getByTestId('cancel-query-button').click()

      // Running indicator should disappear after cancellation
      await expect(page.getByTestId('running-indicator')).not.toBeVisible({ timeout: 5_000 })

      // Execute All should reappear
      await expect(page.getByTestId('toolbar-execute-all')).toBeVisible({ timeout: APP_READY_MS })
    } finally {
      await clearMockQueryDelay(page)
    }
  })

  test('overlay blocks interactions while running', async ({ page }) => {
    await waitForApp(page)
    await openQueryEditorTab(page)
    await setActiveQueryContent(page, 'SELECT * FROM users;')

    await setWindowGlobal(page, '__mockQueryDelay__', 100)

    try {
      // Execute via F9 shortcut
      await page.keyboard.press('F9')

      // Wait for running state
      await expect(page.getByTestId('running-indicator')).toBeVisible({ timeout: APP_READY_MS })

      // Assert overlay is present
      await expect(page.getByTestId('query-execution-overlay')).toBeAttached()

      // Wait for query to complete
      await expect(page.getByTestId('running-indicator')).not.toBeVisible({ timeout: 5_000 })

      // Overlay should be gone
      await expect(page.getByTestId('query-execution-overlay')).not.toBeAttached()
    } finally {
      await clearMockQueryDelay(page)
    }
  })
})
