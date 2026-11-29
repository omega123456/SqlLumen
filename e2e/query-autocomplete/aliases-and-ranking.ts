import { expect, type Page } from '@playwright/test'
import { APP_READY_MS, waitForApp } from '../helpers'
import { openQueryEditorTab, typeQuery } from '../query-editor-helpers'
import {
  EXPECTED_SUGGESTION_ROW_DISPLAY,
  expectAutocomplete,
  openAutocomplete,
  readSuggestionOptionLabels,
} from './helpers'

export async function runWarmUpFlow(page: Page): Promise<void> {
  await waitForApp(page)
  await openQueryEditorTab(page)
  await typeQuery(page, 'SELECT ')
  await page.keyboard.press('Control+Space')
  await page
    .locator('.suggest-widget.visible')
    .waitFor({ state: 'visible', timeout: APP_READY_MS })
    .catch(() => {})
}

export async function assertSuggestionRowBoxDisplay(page: Page): Promise<void> {
  await waitForApp(page)
  await openQueryEditorTab(page)
  await typeQuery(page, 'SELECT * FROM users t WHERE t.')

  const suggestWidget = await openAutocomplete(page, 'email')
  expectAutocomplete(suggestWidget)

  const rowContents = suggestWidget.locator('.monaco-list-row > .contents').first()
  await expect(rowContents).toHaveCSS('display', EXPECTED_SUGGESTION_ROW_DISPLAY)
}

export async function assertUsersAliasColumns(page: Page): Promise<void> {
  await waitForApp(page)
  await openQueryEditorTab(page)

  await typeQuery(page, 'SELECT * FROM users t WHERE t.')

  const suggestWidget = await openAutocomplete(page, 'email')
  expectAutocomplete(suggestWidget)

  await expect(suggestWidget).toContainText('id')
  await expect(suggestWidget).toContainText('email')
  await expect(suggestWidget).toContainText('name')
}

export async function assertQualifiedEventsAliasColumns(page: Page): Promise<void> {
  await waitForApp(page)
  await openQueryEditorTab(page)

  await typeQuery(page, 'SELECT * FROM analytics_db.events e WHERE e.')

  const suggestWidget = await openAutocomplete(page, 'event_name')
  expectAutocomplete(suggestWidget)

  await expect(suggestWidget).toContainText('event_name')
  await expect(suggestWidget).toContainText('user_id')
  await expect(suggestWidget).toContainText('created_at')
}

export async function assertWhereColumnsRankedAboveKeywords(page: Page): Promise<void> {
  await waitForApp(page)
  await openQueryEditorTab(page)

  await typeQuery(page, 'SELECT * FROM users WHERE ')

  const suggestWidget = await openAutocomplete(page, 'email')
  expectAutocomplete(suggestWidget)

  const optionLabels = await readSuggestionOptionLabels(suggestWidget)
  const columnNames = ['id', 'name', 'email', 'status', 'created_at']
  const keywordNames = ['AND', 'OR', 'SELECT', 'FROM', 'WHERE', 'LIMIT', 'LIKE']

  const firstColumnIndex = optionLabels.findIndex((label) =>
    columnNames.some((column) => label.toLowerCase().includes(column.toLowerCase()))
  )
  const firstKeywordIndex = optionLabels.findIndex((label) =>
    keywordNames.some((keyword) => label.toLowerCase().includes(keyword.toLowerCase()))
  )

  expect(firstColumnIndex).toBeGreaterThanOrEqual(0)

  if (firstKeywordIndex >= 0) {
    expect(firstColumnIndex).toBeLessThan(firstKeywordIndex)
  }
}

export async function assertCteAliasColumns(page: Page): Promise<void> {
  await waitForApp(page)
  await openQueryEditorTab(page)

  await typeQuery(
    page,
    'WITH recent AS (SELECT id, total FROM orders) SELECT * FROM recent r WHERE r.'
  )

  const suggestWidget = await openAutocomplete(page, 'total')
  expectAutocomplete(suggestWidget)
  await expect(suggestWidget).toContainText('id')
  await expect(suggestWidget).not.toContainText('user_id')
}

export async function assertDerivedTableAliasColumns(page: Page): Promise<void> {
  await waitForApp(page)
  await openQueryEditorTab(page)

  await typeQuery(page, 'SELECT * FROM (SELECT id, name AS full_name FROM users) d WHERE d.')

  const suggestWidget = await openAutocomplete(page, 'full_name')
  expectAutocomplete(suggestWidget)
  await expect(suggestWidget).toContainText('id')
  await expect(suggestWidget).not.toContainText('email')
}

export async function assertAliasAfterWhereCondition(page: Page): Promise<void> {
  await waitForApp(page)
  await openQueryEditorTab(page)

  await typeQuery(page, 'SELECT * FROM users t WHERE t.id = 1 AND t.')

  const suggestWidget = await openAutocomplete(page, 'email')
  expectAutocomplete(suggestWidget)
  await expect(suggestWidget).toContainText('created_at')
  await expect(suggestWidget).not.toContainText('total')
}

export async function assertUpdateAliasColumns(page: Page): Promise<void> {
  await waitForApp(page)
  await openQueryEditorTab(page)

  await typeQuery(page, 'UPDATE users t SET t.')

  const suggestWidget = await openAutocomplete(page, 'email')
  expectAutocomplete(suggestWidget)
  await expect(suggestWidget).toContainText('created_at')
  await expect(suggestWidget).not.toContainText('total')
}

export async function assertWhereAfterConditionColumns(page: Page): Promise<void> {
  await waitForApp(page)
  await openQueryEditorTab(page)

  await typeQuery(page, 'SELECT * FROM users WHERE id = 1 AND ')

  const suggestWidget = await openAutocomplete(page, 'email')
  expectAutocomplete(suggestWidget)
  await expect(suggestWidget).toContainText('created_at')
  await expect(suggestWidget).not.toContainText('total')
}
