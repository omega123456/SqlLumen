import { test, expect, type Page } from '@playwright/test'
import { APP_READY_MS, deleteWindowGlobal, setWindowGlobal, waitForApp } from './helpers'
import { openQueryEditorTab, setActiveQueryContent } from './query-editor-helpers'

const SHORT_MOCK_QUERY_DELAY_MS = 100
const LONG_MOCK_QUERY_DELAY_MS = 10_000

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

    await setWindowGlobal(page, '__mockQueryDelay__', SHORT_MOCK_QUERY_DELAY_MS)

    try {
      await page.keyboard.press('F9')

      await expect(page.getByTestId('running-indicator')).toBeVisible({ timeout: APP_READY_MS })
      await expect(page.getByTestId('running-timer')).toBeVisible()
      await expect(page.getByTestId('cancel-query-button')).toBeVisible()

      await expect(page.getByTestId('toolbar-execute-all')).not.toBeVisible()

      await expect(page.getByTestId('running-indicator')).not.toBeVisible({
        timeout: APP_READY_MS,
      })

      await expect(page.getByTestId('toolbar-execute-all')).toBeVisible({ timeout: APP_READY_MS })
    } finally {
      await clearMockQueryDelay(page)
    }
  })

  test('cancel button terminates running query', async ({ page }) => {
    await waitForApp(page)
    await openQueryEditorTab(page)
    await setActiveQueryContent(page, 'SELECT * FROM users;')

    await setWindowGlobal(page, '__mockQueryDelay__', LONG_MOCK_QUERY_DELAY_MS)

    try {
      await page.keyboard.press('F9')

      await expect(page.getByTestId('running-indicator')).toBeVisible({ timeout: APP_READY_MS })

      await page.getByTestId('cancel-query-button').click()

      await expect(page.getByTestId('running-indicator')).not.toBeVisible({
        timeout: APP_READY_MS,
      })

      await expect(page.getByTestId('toolbar-execute-all')).toBeVisible({ timeout: APP_READY_MS })
    } finally {
      await clearMockQueryDelay(page)
    }
  })

  test('overlay blocks interactions while running', async ({ page }) => {
    await waitForApp(page)
    await openQueryEditorTab(page)
    await setActiveQueryContent(page, 'SELECT * FROM users;')

    await setWindowGlobal(page, '__mockQueryDelay__', SHORT_MOCK_QUERY_DELAY_MS)

    try {
      await page.keyboard.press('F9')

      await expect(page.getByTestId('running-indicator')).toBeVisible({ timeout: APP_READY_MS })

      await expect(page.getByTestId('query-execution-overlay')).toBeAttached()

      await expect(page.getByTestId('running-indicator')).not.toBeVisible({
        timeout: APP_READY_MS,
      })

      // Overlay should be gone
      await expect(page.getByTestId('query-execution-overlay')).not.toBeAttached()
    } finally {
      await clearMockQueryDelay(page)
    }
  })
})
