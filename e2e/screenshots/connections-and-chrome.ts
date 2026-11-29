import { expect, type Page } from '@playwright/test'
import {
  APP_READY_MS,
  connectToSample,
  mergeWindowStoreState,
  SAMPLE_SESSION_ID,
  type ThemeName,
} from '../helpers'
import {
  getUnionClip,
  openBoardProfile,
  openTwoConnectionSessionsFirstActive,
  ORDERS_PROFILE_NAME,
  resetChromeScrollPositions,
  showConnectionsBoard,
  showDesignReferenceToasts,
  waitForAnimationsToFinish,
} from './helpers'
import { SCHEMA_INDEX_BUILDING_SNAPSHOT } from './scenarios.fixtures'

export async function captureConnectionsPageFull(page: Page, theme: ThemeName): Promise<void> {
  await showConnectionsBoard(page)
  await resetChromeScrollPositions(page)
  await expect(page).toHaveScreenshot(`connections-page-full-${theme}.png`, { fullPage: true })
}

export async function captureToastStack(page: Page, theme: ThemeName): Promise<void> {
  await showDesignReferenceToasts(page)
  await expect(page.getByTestId('toast-stack')).toBeVisible()
  await expect(page.getByTestId('toast-stack')).toHaveScreenshot(`toast-stack-${theme}.png`, {
    animations: 'disabled',
  })
}

export async function captureConnectionProfileEditing(page: Page, theme: ThemeName): Promise<void> {
  await openBoardProfile(page, ORDERS_PROFILE_NAME)
  await page.getByRole('button', { name: 'Test connection' }).click()
  await expect(page.getByText(/^Reachable/)).toBeVisible()
  await page.getByRole('button', { name: 'Edit Security' }).click()
  await resetChromeScrollPositions(page)
  await expect(page).toHaveScreenshot(`connection-profile-edit-${theme}.png`)
}

export async function captureConnectionProfileReading(page: Page, theme: ThemeName): Promise<void> {
  await openBoardProfile(page, ORDERS_PROFILE_NAME)
  await resetChromeScrollPositions(page)
  await expect(page.getByTestId('connection-profile')).toHaveScreenshot(
    `connection-profile-read-${theme}.png`
  )
}

export async function captureConnectionUrlReview(page: Page, theme: ThemeName): Promise<void> {
  await showConnectionsBoard(page)
  const composer = page.getByTestId('connections-composer')
  await composer.fill('mysql://deploy:s3cret@shop-db.acme.io:3306/shop')
  const review = page.getByTestId('url-review')
  await expect(review).toBeVisible()
  const clip = await getUnionClip(page, [composer, review])
  await expect(page).toHaveScreenshot(`connection-url-review-${theme}.png`, { clip })
}

export async function captureColorPickerPopover(page: Page, theme: ThemeName): Promise<void> {
  await openBoardProfile(page, ORDERS_PROFILE_NAME)
  await page.getByRole('button', { name: 'Edit Name and behaviour' }).click()
  await page.getByRole('checkbox', { name: /Use group colour/ }).uncheck()
  await page.getByRole('button', { name: 'Choose color' }).click()
  await expect(page.getByTestId('color-picker-popover')).toBeVisible()
  await expect(page.getByTestId('color-picker-popover')).toHaveScreenshot(
    `color-picker-popover-${theme}.png`
  )
}

export async function captureSslModeDropdown(page: Page, theme: ThemeName): Promise<void> {
  await openBoardProfile(page, ORDERS_PROFILE_NAME)
  await page.getByRole('button', { name: 'Edit Security' }).click()
  const sslMode = page.getByTestId('ssl-mode-dropdown')
  await sslMode.click()
  const listbox = page.getByRole('listbox')
  await expect(listbox).toBeVisible()
  await waitForAnimationsToFinish(listbox)
  const clip = await getUnionClip(page, [sslMode, listbox])
  await expect(page).toHaveScreenshot(`ssl-mode-dropdown-open-${theme}.png`, { clip })
}

export async function captureGlobalContextMenu(page: Page, theme: ThemeName): Promise<void> {
  await openBoardProfile(page, ORDERS_PROFILE_NAME)
  await page.getByRole('button', { name: 'Edit Server' }).click()
  await page.locator('#conn-host').click({ button: 'right' })
  await expect(page.getByTestId('global-context-menu')).toBeVisible()
  await expect(page.getByTestId('global-context-menu')).toHaveScreenshot(
    `global-context-menu-${theme}.png`
  )
}

export async function captureStatusBarIndexing(page: Page, theme: ThemeName): Promise<void> {
  await connectToSample(page)
  await mergeWindowStoreState(page, {
    storeName: '__schemaIndexStore__',
    mergeRecords: {
      connections: {
        [SAMPLE_SESSION_ID]: SCHEMA_INDEX_BUILDING_SNAPSHOT,
      },
    },
  })

  await expect(page.getByTestId('indexing-indicator')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('status-bar')).toHaveScreenshot(
    `status-bar-indexing-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureConnectionTabBarTwoSessions(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await openTwoConnectionSessionsFirstActive(page)
  await expect(page.getByTestId('connection-tab-bar')).toHaveScreenshot(
    `connection-tab-bar-two-sessions-color-accents-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureObjectBrowserConnected(page: Page, theme: ThemeName): Promise<void> {
  await connectToSample(page)
  await expect(page.getByTestId('object-browser')).toHaveScreenshot(
    `object-browser-connected-${theme}.png`
  )
}

export async function captureConnectionHeader(page: Page, theme: ThemeName): Promise<void> {
  await connectToSample(page)
  await expect(page.getByTestId('connection-header')).toHaveScreenshot(
    `connection-header-${theme}.png`
  )
}
