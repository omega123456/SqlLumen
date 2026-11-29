import { expect, type Locator, type Page } from '@playwright/test'
import {
  activeConnectionWorkspace,
  APP_READY_MS,
  callWindowStore,
  connectToSample,
  POLL_INTERVALS_MS,
  readActiveTabId,
  readWindowStore,
  SAMPLE_SESSION_ID,
  waitForSemanticHighlighting,
} from './helpers'

const MONACO_EDITOR_SELECTOR = '.monaco-editor'
const MONACO_INPUT_SELECTOR = '.native-edit-context, textarea.inputarea'
const MONACO_TEXT_LINES_SELECTOR = '.view-lines'

export function monacoEditor(scope: Locator): Locator {
  return scope.locator(MONACO_EDITOR_SELECTOR).first()
}

export function monacoInput(scope: Locator): Locator {
  return monacoEditor(scope).locator(MONACO_INPUT_SELECTOR).first()
}

export function monacoTextLines(scope: Locator): Locator {
  return monacoEditor(scope).locator(MONACO_TEXT_LINES_SELECTOR)
}

export function activePanel(page: Page): Locator {
  return activeConnectionWorkspace(page).locator(
    '[data-testid="workspace-panel"][data-active="true"]'
  )
}

export interface OpenQueryEditorOptions {
  waitForMonaco?: boolean
}

export async function openQueryEditorTab(
  page: Page,
  options: OpenQueryEditorOptions = {}
): Promise<string> {
  const waitForMonaco = options.waitForMonaco ?? true
  await connectToSample(page)
  await expect(activePanel(page).getByTestId('query-editor-tab')).toBeAttached({
    timeout: APP_READY_MS,
  })
  await expect(activePanel(page).getByTestId('editor-toolbar')).toBeVisible({
    timeout: APP_READY_MS,
  })
  if (waitForMonaco) {
    await expect(monacoEditor(activePanel(page))).toBeVisible({
      timeout: APP_READY_MS,
    })
  }
  const tabId = await readActiveTabId(page, SAMPLE_SESSION_ID)
  if (!tabId) {
    throw new Error('Expected active query tab after connecting')
  }
  return tabId
}

export async function focusMonacoEditor(page: Page, timeout = APP_READY_MS) {
  const editorSurface = monacoEditor(activePanel(page))
  await expect(editorSurface).toBeVisible({ timeout })
  await monacoInput(activePanel(page)).evaluate((input) => input.focus())
  return editorSurface
}

export async function waitForQueryContent(page: Page, expectedContent: string) {
  await expect
    .poll(
      async () => {
        const queryState = await readWindowStore<{
          tabs?: Record<string, { content?: string }>
        }>(page, '__queryStore__')
        return Object.values(queryState.tabs ?? {}).some((tab) => tab?.content === expectedContent)
      },
      { timeout: APP_READY_MS, intervals: POLL_INTERVALS_MS }
    )
    .toBe(true)
}

export async function setActiveQueryContent(
  page: Page,
  sql: string,
  tabId?: string
): Promise<string> {
  const activeTabId = tabId ?? (await readActiveTabId(page, SAMPLE_SESSION_ID))
  if (!activeTabId) {
    throw new Error('No active query tab')
  }
  await callWindowStore(page, {
    storeName: '__queryStore__',
    action: 'setContent',
    args: [activeTabId, sql],
  })
  return activeTabId
}

export async function typeQuery(page: Page, sql: string) {
  await focusMonacoEditor(page)
  await setActiveQueryContent(page, sql)
  await waitForQueryContent(page, sql)
  await focusMonacoEditor(page)
}

export async function openQueryEditorWithResults(
  page: Page,
  sql = 'SELECT * FROM users;',
  options: OpenQueryEditorOptions = {}
): Promise<string> {
  const tabId = await openQueryEditorTab(page, options)
  await setActiveQueryContent(page, sql, tabId)
  await expect(activePanel(page).getByTestId('toolbar-execute-all')).toBeEnabled({
    timeout: APP_READY_MS,
  })
  await page.keyboard.press('F9')
  await expect(activePanel(page).getByTestId('result-toolbar')).toBeVisible({
    timeout: APP_READY_MS,
  })
  await expect(activePanel(page).getByTestId('result-grid')).toBeVisible({ timeout: APP_READY_MS })
  await waitForSemanticHighlighting(activePanel(page))
  return tabId
}
