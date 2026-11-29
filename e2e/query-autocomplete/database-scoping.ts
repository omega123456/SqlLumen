import { expect, type Page } from '@playwright/test'
import { APP_READY_MS, SAMPLE_DATABASE, waitForApp } from '../helpers'
import { activePanel, openQueryEditorTab, typeQuery } from '../query-editor-helpers'
import {
  expectAutocomplete,
  openAutocomplete,
  openQueryTabForSelectedDatabase,
  readSuggestionOptionLabels,
  trackSqlParserConsoleErrors,
  waitForActiveResultValue,
} from './helpers'

export async function assertFromWithoutSelectedDatabase(page: Page): Promise<void> {
  const parserErrors = trackSqlParserConsoleErrors(page)

  await waitForApp(page)
  await openQueryEditorTab(page)

  await typeQuery(page, 'SELECT * FROM ')

  const suggestWidget = await openAutocomplete(page, SAMPLE_DATABASE)
  expectAutocomplete(suggestWidget)
  await expect(suggestWidget).toContainText(SAMPLE_DATABASE)
  await expect(suggestWidget).toContainText('analytics_db')
  await expect(suggestWidget).not.toContainText('users')
  await expect(suggestWidget).not.toContainText('orders')
  await expect(suggestWidget).not.toContainText('events')

  expect(parserErrors).toEqual([])
}

export async function assertFromRanksDatabasesAboveKeywords(page: Page): Promise<void> {
  await waitForApp(page)
  await openQueryEditorTab(page)

  await typeQuery(page, 'SELECT * FROM ')

  const suggestWidget = await openAutocomplete(page, SAMPLE_DATABASE)
  expectAutocomplete(suggestWidget)

  const optionLabels = await readSuggestionOptionLabels(suggestWidget)
  const databaseNames = [SAMPLE_DATABASE, 'analytics_db', 'staging_db']
  const keywordNames = ['SELECT', 'FROM', 'WHERE', 'ORDER', 'GROUP', 'LIMIT']

  const firstDatabaseIndex = optionLabels.findIndex((label) =>
    databaseNames.some((database) => label.toLowerCase().includes(database.toLowerCase()))
  )
  const firstKeywordIndex = optionLabels.findIndex((label) =>
    keywordNames.some((keyword) => label.toLowerCase().includes(keyword.toLowerCase()))
  )

  expect(firstDatabaseIndex).toBeGreaterThanOrEqual(0)
  expect(firstKeywordIndex).toBeGreaterThanOrEqual(0)
  expect(firstDatabaseIndex).toBeLessThan(firstKeywordIndex)
}

export async function assertFromWithSelectedDatabaseScopesTables(page: Page): Promise<void> {
  await openQueryTabForSelectedDatabase(page, SAMPLE_DATABASE)

  await typeQuery(page, 'SELECT * FROM ')

  const suggestWidget = await openAutocomplete(page, 'users')
  expectAutocomplete(suggestWidget)
  await expect(suggestWidget).toContainText('users')
  await expect(suggestWidget).toContainText('orders')
  await expect(suggestWidget).toContainText('products')
  await expect(suggestWidget).not.toContainText('events')
}

export async function assertObjectBrowserDatabaseChangesSessionDatabase(
  page: Page
): Promise<void> {
  await openQueryTabForSelectedDatabase(page, 'analytics_db')

  await typeQuery(page, 'SELECT DATABASE();')
  await page.keyboard.press('F9')

  await expect(activePanel(page).getByTestId('result-grid')).toBeAttached({
    timeout: APP_READY_MS,
  })
  await waitForActiveResultValue(page, 'analytics_db')
}

export async function assertFromWithSelectedDatabaseRanksSchemaBeforeKeywords(
  page: Page
): Promise<void> {
  await openQueryTabForSelectedDatabase(page, 'analytics_db')

  await typeQuery(page, 'SELECT * FROM ')

  const suggestWidget = await openAutocomplete(page, 'events')
  expectAutocomplete(suggestWidget)
  await expect(suggestWidget).toContainText('analytics_db')
  await expect(suggestWidget).toContainText('events')

  const optionLabels = await readSuggestionOptionLabels(suggestWidget)

  const firstSchemaIndex = optionLabels.findIndex((label) =>
    ['analytics_db', 'events'].some((name) => label.toLowerCase().includes(name.toLowerCase()))
  )
  const firstKeywordIndex = optionLabels.findIndex((label) =>
    ['lateral', 'select', 'from', 'where', 'order', 'group', 'limit'].some((keyword) =>
      label.toLowerCase().includes(keyword)
    )
  )

  expect(firstSchemaIndex).toBeGreaterThanOrEqual(0)
  if (firstKeywordIndex >= 0) {
    expect(firstSchemaIndex).toBeLessThan(firstKeywordIndex)
  }
}

export async function assertFromIgnoresConnectionDefaultDatabase(page: Page): Promise<void> {
  await waitForApp(page)
  await openQueryEditorTab(page)

  await typeQuery(page, 'SELECT * FROM ')

  const suggestWidget = await openAutocomplete(page, SAMPLE_DATABASE)
  expectAutocomplete(suggestWidget)
  await expect(suggestWidget).toContainText(SAMPLE_DATABASE)
  await expect(suggestWidget).toContainText('analytics_db')
  await expect(suggestWidget).toContainText('staging_db')
  await expect(suggestWidget).not.toContainText('users')
  await expect(suggestWidget).not.toContainText('orders')
  await expect(suggestWidget).not.toContainText('products')
  await expect(suggestWidget).not.toContainText('events')
}
