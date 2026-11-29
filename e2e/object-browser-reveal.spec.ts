import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  activeWorkspaceTabMembers,
  APP_READY_MS,
  connectToSample,
  overrideFixture,
  readActiveTabId,
  SAMPLE_DATABASE,
  visibleBoxShadow,
  waitForApp,
} from './helpers'

const MANY_TABLE_COUNT = 60
const TABLE_NUMBER_PAD_WIDTH = 3
const SCROLL_PAST_HEADER_PX = 600
const SUBPIXEL_ROUNDING_TOLERANCE_PX = 0.5

const MANY_TABLES = Array.from(
  { length: MANY_TABLE_COUNT },
  (_, index) => `table_${String(index + 1).padStart(TABLE_NUMBER_PAD_WIDTH, '0')}`
)

/** Serve a long table list through the fixture registry so the tree scrolls. */
async function overrideTableList(page: Page, tables: string[]): Promise<void> {
  await overrideFixture(page, {
    domain: 'schemaObjects',
    key: 'table',
    data: tables,
    resetFirst: true,
  })
}

function objectBrowser(page: Page): Locator {
  return page.getByTestId('object-browser')
}

function treeScroller(page: Page): Locator {
  return page.getByTestId('object-browser-scroll')
}

function ecommerceStickyRow(page: Page): Locator {
  return objectBrowser(page)
    .locator('[data-database-section]')
    .filter({ has: page.getByText(SAMPLE_DATABASE, { exact: true }) })
    .locator('[data-testid^="tree-node-sticky-"]')
}

function treeRow(page: Page, label: string): Locator {
  return objectBrowser(page).getByRole('treeitem').filter({ hasText: label }).first()
}

async function expandEcommerceTables(page: Page): Promise<void> {
  await objectBrowser(page).getByText(SAMPLE_DATABASE, { exact: true }).click()
  await objectBrowser(page).getByText('Tables', { exact: true }).first().click()
  await expect(treeRow(page, 'table_060')).toBeAttached({ timeout: APP_READY_MS })
}

test.describe('object browser pinned database row and reveal', () => {
  test.beforeEach(async ({ page }) => {
    await waitForApp(page)
    await overrideTableList(page, MANY_TABLES)
    await connectToSample(page)
  })

  test('pins the database row while scrolling and reveals it on click', async ({ page }) => {
    await expandEcommerceTables(page)
    await expect(page.getByTestId('connection-active-database')).toContainText(SAMPLE_DATABASE)

    const scroller = treeScroller(page)
    const sticky = ecommerceStickyRow(page)
    await expect(sticky).not.toHaveAttribute('data-pinned', 'true')

    await scroller.evaluate((scrollerElement, scrollTopPx) => {
      scrollerElement.scrollTop = scrollTopPx
    }, SCROLL_PAST_HEADER_PX)
    await expect(sticky).toHaveAttribute('data-pinned', 'true')

    const scrollerBox = await scroller.boundingBox()
    const stickyBox = await sticky.boundingBox()
    expect(scrollerBox).not.toBeNull()
    expect(stickyBox).not.toBeNull()
    expect(Math.abs((stickyBox?.y ?? 0) - (scrollerBox?.y ?? 0))).toBeLessThanOrEqual(1)

    await sticky.getByRole('treeitem').click()

    await expect(sticky).not.toHaveAttribute('data-pinned', 'true')
    // The database stays expanded: clicking the pinned row reveals instead of collapsing
    await expect(treeRow(page, 'table_001')).toBeVisible()
  })

  test('reveals the active tab object from the tab menu and with Shift+F1', async ({ page }) => {
    await expandEcommerceTables(page)
    await treeRow(page, 'table_045').click()
    const tabId = await readActiveTabId(page)
    expect(tabId).not.toBeNull()

    const scroller = treeScroller(page)
    const row = treeRow(page, 'table_045')

    await scroller.evaluate((scrollerElement) => {
      scrollerElement.scrollTop = 0
    })
    await expect(row).not.toBeInViewport()
    await activeWorkspaceTabMembers(page)
      .getByTestId(`workspace-tab-${tabId}`)
      .click({ button: 'right' })
    const item = page.getByTestId('tab-context-menu-item-reveal-in-object-browser')
    await expect(item).toContainText('Shift F1')
    await item.click()

    await expect(row).toBeFocused({ timeout: APP_READY_MS })
    await expect(row).toBeInViewport()
    await expect(row).toHaveAttribute('aria-selected', 'true')
    const sticky = ecommerceStickyRow(page)
    const rowBox = await row.boundingBox()
    const stickyBox = await sticky.boundingBox()
    expect((rowBox?.y ?? 0) + SUBPIXEL_ROUNDING_TOLERANCE_PX).toBeGreaterThanOrEqual(
      (stickyBox?.y ?? 0) + (stickyBox?.height ?? 0)
    )

    await scroller.evaluate((scrollerElement) => {
      scrollerElement.scrollTop = 0
    })
    await expect(row).not.toBeInViewport()
    await activeWorkspaceTabMembers(page).getByTestId(`workspace-tab-${tabId}`).focus()
    await page.keyboard.press('Shift+F1')

    await expect(row).toBeFocused({ timeout: APP_READY_MS })
    await expect(row).toBeInViewport()
    // Revealing shows the selection, not the keyboard focus ring
    await expect.poll(() => visibleBoxShadow(row)).toBe('none')

    // The ring comes back as soon as the user navigates with the keyboard
    await page.keyboard.press('ArrowDown')
    const nextRow = treeRow(page, 'table_046')
    await expect(nextRow).toBeFocused()
    await expect.poll(() => visibleBoxShadow(nextRow)).not.toBe('none')
  })
})
