import { expect, type ConsoleMessage, type Locator, type Page } from '@playwright/test'
import {
  APP_READY_MS,
  connectToSample,
  deleteWindowGlobal,
  POLL_INTERVALS_MS,
  setWindowGlobal,
  waitForApp,
} from '../helpers'
import { activePanel, focusMonacoEditor, monacoEditor } from '../query-editor-helpers'
import { MALFORMED_SCHEMA_METADATA } from './schema.fixtures'

const TEXT_CONTENT_READ_TIMEOUT_MS = 100

export const EXPECTED_SUGGESTION_ROW_DISPLAY = 'block'

function isSqlParserError(message: ConsoleMessage): boolean {
  const isError = message.type() === 'error'
  if (!isError) {
    return false
  }
  const text = message.text()
  return text.includes('no viable alternative at input') || text.includes('extraneous input')
}

export function trackSqlParserConsoleErrors(page: Page): string[] {
  const errors: string[] = []

  page.on('console', (message) => {
    if (isSqlParserError(message)) {
      errors.push(message.text())
    }
  })

  return errors
}

export async function waitForActiveResultValue(page: Page, expectedValue: string): Promise<void> {
  await activePanel(page).getByTestId('view-mode-text').click()
  const firstRow = activePanel(page).getByTestId('text-view-row').first()
  await expect
    .poll(
      async () =>
        ((await firstRow.textContent({ timeout: TEXT_CONTENT_READ_TIMEOUT_MS })) ?? '').trim(),
      {
        timeout: APP_READY_MS,
        intervals: POLL_INTERVALS_MS,
      }
    )
    .toBe(expectedValue)
}

export async function openAutocomplete(
  page: Page,
  expectedText?: string,
  options: { allowNoWidget?: boolean } = {}
): Promise<Locator | null> {
  const suggestWidget = page.locator('.suggest-widget.visible')
  await focusMonacoEditor(page)
  await page.keyboard.press('Control+Space').catch(() => undefined)

  const visible = await suggestWidget
    .waitFor({ state: 'visible', timeout: APP_READY_MS })
    .then(() => true)
    .catch(() => false)

  if (!visible) {
    if (options.allowNoWidget) {
      return null
    }
    await expect(suggestWidget).toBeVisible({ timeout: APP_READY_MS })
  }

  if (expectedText) {
    await expect(suggestWidget).toContainText(expectedText, { timeout: APP_READY_MS })
  }

  return suggestWidget
}

export async function selectDatabaseInObjectBrowser(
  page: Page,
  databaseName: string
): Promise<void> {
  await page.getByTestId('object-browser').getByRole('tree').getByText(databaseName).first().click()
}

export async function openQueryTabForSelectedDatabase(
  page: Page,
  databaseName: string
): Promise<void> {
  await waitForApp(page)
  await connectToSample(page)
  await selectDatabaseInObjectBrowser(page, databaseName)
  await page.getByTestId('new-query-tab-button').click()
  await expect(activePanel(page).getByTestId('query-editor-tab')).toBeAttached({
    timeout: APP_READY_MS,
  })
  await expect(monacoEditor(activePanel(page))).toBeVisible({
    timeout: APP_READY_MS,
  })
}

export async function readSuggestionOptionLabels(suggestWidget: Locator): Promise<string[]> {
  return suggestWidget
    .locator('.monaco-list-row')
    .evaluateAll((rows) =>
      rows.map((row) => row.getAttribute('aria-label') ?? row.textContent ?? '')
    )
}

export async function injectMalformedSchemaMetadata(page: Page): Promise<void> {
  await setWindowGlobal(page, '__PLAYWRIGHT_SCHEMA_METADATA_OVERRIDE__', MALFORMED_SCHEMA_METADATA)
}

export async function clearSchemaMetadataOverride(page: Page): Promise<void> {
  if (page.isClosed()) {
    return
  }

  try {
    await deleteWindowGlobal(page, '__PLAYWRIGHT_SCHEMA_METADATA_OVERRIDE__')
  } catch {
    return
  }
}

export function expectAutocomplete(
  suggestWidget: Locator | null
): asserts suggestWidget is Locator {
  expect(suggestWidget).not.toBeNull()
}
