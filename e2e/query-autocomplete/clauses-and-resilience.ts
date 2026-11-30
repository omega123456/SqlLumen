import { expect, type ConsoleMessage, type Page } from '@playwright/test'
import { SAMPLE_DATABASE, waitForApp } from '../helpers'
import { openQueryEditorTab, typeQuery } from '../query-editor-helpers'
import {
  clearSchemaMetadataOverride,
  expectAutocomplete,
  injectMalformedSchemaMetadata,
  openAutocomplete,
} from './helpers'

export async function assertInvalidTableDotDoesNotSuggestColumns(page: Page): Promise<void> {
  await waitForApp(page)
  await openQueryEditorTab(page)

  await typeQuery(page, 'SELECT * FROM users.')

  const suggestWidget = await openAutocomplete(page, undefined, { allowNoWidget: true })
  if (suggestWidget) {
    await expect(suggestWidget).not.toContainText('email')
    await expect(suggestWidget).not.toContainText('created_at')
  }
}

export async function assertNoLowercaseSqlSnippets(page: Page): Promise<void> {
  await waitForApp(page)
  await openQueryEditorTab(page)

  await typeQuery(page, 'selec')

  const suggestWidget = await openAutocomplete(page, 'SELECT')
  expectAutocomplete(suggestWidget)
  await expect(suggestWidget).toContainText('SELECT')
  await expect(suggestWidget).not.toContainText('select-join')
  await expect(suggestWidget).not.toContainText('select-order-by')
  await expect(suggestWidget).not.toContainText('insert-into-select')
  await expect(suggestWidget).not.toContainText('create-table-as-select')
}

export async function assertStatementAfterUnfinishedSuggestsKeywords(page: Page): Promise<void> {
  await waitForApp(page)
  await openQueryEditorTab(page)

  await typeQuery(
    page,
    "-- note\n\nSELECT 1\n\nselect\n\nSELECT * FROM users u WHERE u.name = '';\n\nca"
  )

  const suggestWidget = await openAutocomplete(page, 'CALL')
  expectAutocomplete(suggestWidget)
  await expect(suggestWidget).toContainText('CALL')
}

export async function assertBuiltInSqlFunctions(page: Page): Promise<void> {
  await waitForApp(page)
  await openQueryEditorTab(page)

  await typeQuery(page, 'SELECT SL')

  const suggestWidget = await openAutocomplete(page, 'SLEEP')
  expectAutocomplete(suggestWidget)
  await expect(suggestWidget).toContainText('SLEEP')
}

export async function assertCallSuggestsDatabasesAndProcedures(page: Page): Promise<void> {
  await waitForApp(page)
  await openQueryEditorTab(page)

  await typeQuery(page, 'CALL ')

  const suggestWidget = await openAutocomplete(page, 'sp_get_orders')
  expectAutocomplete(suggestWidget)
  await expect(suggestWidget).toContainText(SAMPLE_DATABASE)
  await expect(suggestWidget).toContainText('analytics_db')
  await expect(suggestWidget).toContainText('staging_db')
  await expect(suggestWidget).toContainText('sp_get_orders')
  await expect(suggestWidget).not.toContainText('fn_calculate_total')
}

export async function assertSelectStarSuggestsClauseKeywords(page: Page): Promise<void> {
  await waitForApp(page)
  await openQueryEditorTab(page)

  await typeQuery(page, 'SELECT * ')

  const suggestWidget = await openAutocomplete(page, 'FROM')
  expectAutocomplete(suggestWidget)
  await expect(suggestWidget).not.toContainText('email')
  await expect(suggestWidget).not.toContainText(SAMPLE_DATABASE)
}

function isInvalidCompletionWarning(message: ConsoleMessage): boolean {
  const isWarning = message.type() === 'warning'
  return isWarning && message.text().includes('did IGNORE invalid completion item')
}

export async function assertMalformedSchemaMetadataIgnored(page: Page): Promise<void> {
  const invalidCompletionWarnings: string[] = []

  page.on('console', (message) => {
    if (isInvalidCompletionWarning(message)) {
      invalidCompletionWarnings.push(message.text())
    }
  })

  try {
    await waitForApp(page)
    await injectMalformedSchemaMetadata(page)
    await openQueryEditorTab(page)
    await typeQuery(page, 'SELECT * FROM valid_db.')

    const suggestWidget = await openAutocomplete(page, 'users')
    expectAutocomplete(suggestWidget)
    await expect(suggestWidget).toContainText('users')

    expect(invalidCompletionWarnings).toEqual([])
  } finally {
    await clearSchemaMetadataOverride(page)
  }
}
