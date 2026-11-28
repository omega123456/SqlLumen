import { expect, type Locator, type Page } from '@playwright/test'
import { APP_READY_MS, connectToSample } from './helpers'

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

export function activePanel(page: Page) {
  return page.locator('[data-testid="workspace-panel"][data-active="true"]')
}

export async function openQueryEditorTab(page: Page) {
  // A new connection opens with one blank, active query tab
  await connectToSample(page)
  await expect(activePanel(page).getByTestId('query-editor-tab')).toBeAttached({
    timeout: APP_READY_MS,
  })
  await expect(monacoEditor(activePanel(page))).toBeVisible({
    timeout: APP_READY_MS,
  })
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
      async () =>
        page.evaluate((expected) => {
          const queryStore = (
            window as unknown as {
              __queryStore__?: {
                getState?: () => {
                  tabs?: Record<string, { content?: string }>
                }
              }
            }
          ).__queryStore__

          return Object.values(queryStore?.getState?.().tabs ?? {}).some(
            (tab) => tab?.content === expected
          )
        }, expectedContent),
      { timeout: 5_000, intervals: [100, 200, 300] }
    )
    .toBe(true)
}

export async function typeQuery(page: Page, sql: string) {
  await focusMonacoEditor(page)
  await page.evaluate((content) => {
    const workspaceStore = (window as unknown as Record<string, unknown>).__workspaceStore__ as {
      getState: () => { activeTabByConnection: Record<string, string | null> }
    }
    const queryStore = (window as unknown as Record<string, unknown>).__queryStore__ as {
      getState: () => { setContent: (id: string, content: string) => void }
    }
    const activeTabId = workspaceStore.getState().activeTabByConnection['session-playwright-1']
    if (!activeTabId) {
      throw new Error('No active query tab')
    }
    queryStore.getState().setContent(activeTabId, content)
  }, sql)
  await waitForQueryContent(page, sql)
  await focusMonacoEditor(page)
}
