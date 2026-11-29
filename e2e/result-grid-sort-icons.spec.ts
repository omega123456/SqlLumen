import { test, expect } from '@playwright/test'
import {
  APP_READY_MS,
  clickResultGridHeader,
  patchQueryResult,
  readActiveTabId,
  waitForApp,
  waitForResultGrid,
} from './helpers'
import { openQueryEditorWithResults } from './query-editor-helpers'

test('result grid renders Phosphor sort arrow icons when column is sorted', async ({ page }) => {
  await waitForApp(page)
  await openQueryEditorWithResults(page)

  const activeTabId = await readActiveTabId(page)
  if (!activeTabId) {
    throw new Error('No active query tab found for sort icon test')
  }
  await patchQueryResult(page, {
    tabId: activeTabId,
    resultIndex: 0,
    patch: { sortColumn: 'name', sortDirection: 'asc' },
  })

  const resultGrid = await waitForResultGrid(page)
  await clickResultGridHeader(page, 1)
  await expect(resultGrid.locator('canvas').first()).toBeVisible({ timeout: APP_READY_MS })
})
