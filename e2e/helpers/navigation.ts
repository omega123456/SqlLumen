import { expect, type Locator, type Page } from '@playwright/test'
import { APP_READY_MS, SAMPLE_DATABASE, type ThemeName } from './constants'
import { dismissAllToasts } from './store'

const NO_BOX_SHADOW = 'none'
const TRANSPARENT_EMPTY_SHADOW_LAYER = /rgba\(0, 0, 0, 0\) 0px 0px 0px 0px/g
const SHADOW_LAYER_SEPARATOR = /^[, ]+|[, ]+$/g
const APP_BOOT_RETRY_INTERVAL_MS = 500

export interface BoundingBox {
  x: number
  y: number
  width: number
  height: number
}

export async function requireBoundingBox(
  target: { boundingBox: () => Promise<BoundingBox | null> },
  label = 'element'
): Promise<BoundingBox> {
  const box = await target.boundingBox()
  if (!box) {
    throw new Error(`Expected ${label} to have a bounding box`)
  }
  return box
}

export function requireViewportSize(page: Page): { width: number; height: number } {
  const viewport = page.viewportSize()
  if (!viewport) {
    throw new Error('Expected page to have a viewport size')
  }
  return viewport
}

export async function currentTheme(page: Page): Promise<ThemeName> {
  const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark'))
  return isDark ? 'dark' : 'light'
}

export async function visibleBoxShadow(locator: Locator): Promise<string> {
  const boxShadow = await locator.evaluate((element) => getComputedStyle(element).boxShadow)
  const visibleLayers = boxShadow
    .replace(TRANSPARENT_EMPTY_SHADOW_LAYER, '')
    .replace(SHADOW_LAYER_SEPARATOR, '')
  return visibleLayers.trim() || NO_BOX_SHADOW
}

async function bootApp(page: Page): Promise<void> {
  await page.goto('/', { waitUntil: 'load', timeout: APP_READY_MS })
  await expect(page.getByTestId('app-layout')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('status-bar')).toContainText('Ready', {
    timeout: APP_READY_MS,
  })
  await page.evaluate(() => document.fonts.ready)
}

export async function waitForApp(page: Page): Promise<void> {
  await expect(() => bootApp(page)).toPass({
    intervals: [APP_BOOT_RETRY_INTERVAL_MS],
    timeout: APP_READY_MS,
  })
}

export async function openConnectionsPage(page: Page): Promise<void> {
  const connectionsPage = page.getByTestId('connections-page')
  if (!(await connectionsPage.isVisible())) {
    await page.getByRole('button', { name: 'Show connections' }).click()
  }
  await expect(connectionsPage).toBeVisible({ timeout: APP_READY_MS })
  await expect(
    connectionsPage.getByRole('button', { name: 'Connect to Sample MySQL' }).first()
  ).toBeVisible({ timeout: APP_READY_MS })
}

export async function openSampleProfile(page: Page): Promise<void> {
  await openConnectionsPage(page)
  await page.getByRole('button', { name: 'Edit Sample MySQL' }).first().click()
  await expect(page.getByTestId('connection-profile')).toBeVisible({ timeout: APP_READY_MS })
}

export async function connectToSample(
  page: Page,
  options: {
    dismissToasts?: boolean
    waitForDatabaseNode?: boolean
  } = {}
): Promise<void> {
  const { dismissToasts = true, waitForDatabaseNode = true } = options

  await openConnectionsPage(page)
  await page.getByRole('button', { name: 'Connect to Sample MySQL' }).first().click()
  await expect(page.getByTestId('connections-page')).toBeHidden({ timeout: APP_READY_MS })
  await expect(page.getByTestId('object-browser')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('status-bar')).toContainText('Connected', { timeout: APP_READY_MS })

  if (waitForDatabaseNode) {
    await expect(
      page.getByTestId('object-browser').getByRole('tree').getByText(SAMPLE_DATABASE)
    ).toBeVisible({
      timeout: APP_READY_MS,
    })
  }

  if (dismissToasts) {
    await dismissAllToasts(page)
  }
}

export async function waitForSemanticHighlighting(scope: Page | Locator): Promise<void> {
  const visibleEditor = scope.getByTestId('monaco-editor-wrapper').filter({ visible: true }).first()
  await expect(visibleEditor).toHaveAttribute('data-semantic-highlighting', 'ready', {
    timeout: APP_READY_MS,
  })
}
