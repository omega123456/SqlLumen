import { expect, type Page } from '@playwright/test'
import {
  APP_READY_MS,
  activeWorkspaceTabMembers,
  activeWorkspaceTabs,
  callWindowStore,
  connectToSample,
  dismissAllToasts,
  openWorkspaceTab,
  openWorkspaceTabs,
  SAMPLE_DATABASE,
  SAMPLE_SESSION_ID,
  waitForApp,
  type ThemeName,
} from '../helpers'
import {
  blurActiveElement,
  ensureTheme,
  openSchemaInfoWithWorkspaceTabStrip,
  resetChromeScrollPositions,
} from './helpers'
import {
  chooseCopyToHostTarget,
  openCommandPalette,
  openCopyToHostDialog,
  prepareCommandPalette,
} from './setup-helpers'

const OVERFLOW_SCHEMA_INFO_TABLES = [
  'categories',
  'customers',
  'inventory',
  'order_items',
  'payments',
  'products',
  'reviews',
  'shipments',
  'users',
]

export async function captureSchemaInfoDdl(page: Page, theme: ThemeName): Promise<void> {
  await connectToSample(page)
  await openWorkspaceTab(page, {
    type: 'schema-info',
    label: 'users',
    connectionId: SAMPLE_SESSION_ID,
    databaseName: SAMPLE_DATABASE,
    objectName: 'users',
    objectType: 'table',
  })

  await expect(page.getByTestId('schema-info-tab')).toBeVisible()
  await expect(page.getByTestId('stats-row')).toBeVisible()

  await page.getByRole('button', { name: 'DDL' }).click()
  await expect(page.getByTestId('ddl-panel')).toBeVisible()
  await page.mouse.move(0, 0)

  await expect(page.getByTestId('schema-info-tab')).toHaveScreenshot(
    `schema-info-ddl-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureWorkspaceTabsStrip(page: Page, theme: ThemeName): Promise<void> {
  await openSchemaInfoWithWorkspaceTabStrip(page)
  await expect(activeWorkspaceTabs(page)).toHaveScreenshot(
    `workspace-tabs-above-schema-info-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureWorkspaceAreaSchemaInfo(page: Page, theme: ThemeName): Promise<void> {
  await openSchemaInfoWithWorkspaceTabStrip(page)
  await openWorkspaceTabs(
    page,
    OVERFLOW_SCHEMA_INFO_TABLES.map((name) => ({
      type: 'schema-info',
      label: name,
      connectionId: SAMPLE_SESSION_ID,
      databaseName: SAMPLE_DATABASE,
      objectName: name,
      objectType: 'table',
    }))
  )
  await expect(activeWorkspaceTabMembers(page).getByTestId('tab-strip-scroll-end')).toBeEnabled()
  await expect(page.getByTestId('stats-row')).toBeVisible()
  await expect(page.getByTestId('workspace-area')).toHaveScreenshot(
    `workspace-area-schema-info-with-tabs-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureObjectBrowserTableContextMenu(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await connectToSample(page)
  await page
    .getByTestId('object-browser')
    .getByRole('tree')
    .getByText(SAMPLE_DATABASE)
    .first()
    .click()
  await expect(page.getByTestId('object-browser').getByText('Tables')).toBeVisible()
  await page.getByTestId('object-browser').getByText('Tables').click()
  await expect(page.getByTestId('object-browser').getByText('users')).toBeVisible()

  await page.getByText('users').click({ button: 'right' })
  await expect(page.getByTestId('object-browser-context-menu')).toBeVisible()
  await expect(page.getByTestId('ctx-design-table')).toBeEnabled()

  await expect(page.getByTestId('object-browser-context-menu')).toHaveScreenshot(
    `object-browser-table-context-menu-${theme}.png`
  )
}

export async function captureConfirmDialogDropDatabase(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await connectToSample(page)
  const dbNode = page
    .getByTestId('object-browser')
    .getByRole('tree')
    .getByText(SAMPLE_DATABASE)
    .first()
  await dbNode.click({ button: 'right' })
  await expect(page.getByTestId('object-browser-context-menu')).toBeVisible()

  await page.getByTestId('ctx-drop-database').click()
  await expect(page.getByTestId('confirm-dialog')).toBeVisible()

  await expect(page.getByTestId('confirm-dialog')).toHaveScreenshot(
    `confirm-dialog-drop-database-${theme}.png`
  )
}

export async function captureCreateDatabaseDialog(page: Page, theme: ThemeName): Promise<void> {
  await connectToSample(page)
  const dbNode = page
    .getByTestId('object-browser')
    .getByRole('tree')
    .getByText(SAMPLE_DATABASE)
    .first()
  await dbNode.click({ button: 'right' })
  await expect(page.getByTestId('object-browser-context-menu')).toBeVisible()

  await page.getByTestId('ctx-create-database').click()
  await expect(page.getByTestId('create-database-dialog')).toBeVisible()
  await expect(page.getByTestId('create-db-form')).not.toHaveAttribute('aria-busy')

  await page.getByTestId('object-browser-scroll').evaluate((element) => {
    element.scrollTop = 0
  })
  await page.evaluate(() => {
    window.scrollTo(0, 0)
  })

  await expect(page).toHaveScreenshot(`create-database-dialog-${theme}.png`, {
    animations: 'disabled',
  })
}

export async function captureCopyToHostDialogOptions(page: Page, theme: ThemeName): Promise<void> {
  await openCopyToHostDialog(page, 'table')
  await chooseCopyToHostTarget(page)
  await page.getByTestId('copy-target-database').click()
  await page.getByTestId('copy-target-database-option-__new__').click()
  await page.getByTestId('copy-new-database-name').fill('warehouse_clone')
  await page.getByTestId('copy-type').click()
  await page.getByTestId('copy-type-option-structureOnly').click()
  await expect(page.getByTestId('copy-to-host-dialog')).toHaveScreenshot(
    `copy-to-host-dialog-options-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureSqlDumpDialog(page: Page, theme: ThemeName): Promise<void> {
  await connectToSample(page)
  await expect(
    page.getByTestId('object-browser').getByRole('tree').getByText(SAMPLE_DATABASE)
  ).toBeVisible({
    timeout: APP_READY_MS,
  })
  await page
    .getByTestId('object-browser')
    .getByRole('tree')
    .getByText(SAMPLE_DATABASE)
    .click({ button: 'right' })
  await expect(page.getByTestId('object-browser-context-menu')).toBeVisible({
    timeout: APP_READY_MS,
  })
  await page.getByTestId('ctx-export-dump').click()
  await expect(page.getByTestId('sql-dump-dialog')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('dump-object-tree')).toBeVisible({ timeout: APP_READY_MS })
  await resetChromeScrollPositions(page)
  await expect(page).toHaveScreenshot(`sql-dump-dialog-${theme}.png`, {
    animations: 'disabled',
  })
}

export async function captureSqlImportDialogRunning(page: Page, theme: ThemeName): Promise<void> {
  await connectToSample(page)
  await callWindowStore(page, {
    storeName: '__importDialogStore__',
    action: 'openImportDialog',
    args: [SAMPLE_SESSION_ID, '/mock/data/schema_dump.sql'],
  })
  await expect(page.getByTestId('sql-import-dialog')).toBeVisible({ timeout: APP_READY_MS })
  await page.getByTestId('import-submit-button').click()
  await expect(page.getByTestId('import-progress')).toBeVisible({ timeout: APP_READY_MS })
  await dismissAllToasts(page)
  await resetChromeScrollPositions(page)
  await expect(page).toHaveScreenshot(`sql-import-dialog-running-${theme}.png`, {
    animations: 'disabled',
  })
}

export async function captureSnapshotDialogPopulated(page: Page, theme: ThemeName): Promise<void> {
  await page.getByTestId('snapshots-button').click()
  await expect(page.getByTestId('snapshot-dialog')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('snapshot-row-3')).toBeVisible({ timeout: APP_READY_MS })
  await blurActiveElement(page)
  await expect(page.getByTestId('snapshot-dialog')).toHaveScreenshot(
    `snapshot-dialog-populated-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureCommandPaletteResults(page: Page, theme: ThemeName): Promise<void> {
  await waitForApp(page)
  await ensureTheme(page, theme)
  await prepareCommandPalette(page)
  await openCommandPalette(page)
  await page.getByTestId('command-palette-input').fill('user')
  await expect(page.getByTestId('command-palette-results')).toContainText('users')
  await expect(page.getByTestId('command-palette')).toHaveScreenshot(
    `command-palette-results-${theme}.png`,
    { animations: 'disabled' }
  )
}
