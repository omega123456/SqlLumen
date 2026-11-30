import { test, expect, type Page } from '@playwright/test'
import { APP_READY_MS, overrideFixture, waitForApp } from './helpers'

const SELECTED_SNAPSHOT_CREATED_YEAR = '2026'

async function overrideSnapshotList(page: Page, list: unknown): Promise<void> {
  await overrideFixture(page, {
    domain: 'snapshotList',
    key: 'default',
    data: list,
    resetFirst: true,
  })
}

async function openSnapshotDialog(page: Page): Promise<void> {
  await page.getByTestId('snapshots-button').click()
  await expect(page.getByTestId('snapshot-dialog')).toBeVisible({ timeout: APP_READY_MS })
}

test.describe('session snapshots', () => {
  test.beforeEach(async ({ page }) => {
    await waitForApp(page)
  })

  test('opens the snapshot dialog from the toolbar button', async ({ page }) => {
    await openSnapshotDialog(page)
    await expect(page.getByText('Session Snapshots')).toBeVisible()
  })

  test('renders the three default fixture snapshot rows', async ({ page }) => {
    await openSnapshotDialog(page)

    await expect(page.getByTestId('snapshot-row-3')).toBeVisible()
    await expect(page.getByTestId('snapshot-row-2')).toBeVisible()
    await expect(page.getByTestId('snapshot-row-1')).toBeVisible()

    const topRow = page.getByTestId('snapshot-row-3')
    await expect(topRow).toContainText('Manual')
    await expect(topRow).toContainText('3 connections · 7 tabs')
    await expect(topRow).toContainText('ProdDB: 4 · Staging: 2 · Analytics: 1')
  })

  test('selecting a row enables the Restore button', async ({ page }) => {
    await openSnapshotDialog(page)

    const restoreButton = page.getByTestId('snapshot-restore-button')
    await expect(restoreButton).toBeDisabled()

    await page.getByTestId('snapshot-row-3').click()
    await expect(restoreButton).toBeEnabled()
  })

  test('restore opens a confirmation showing the snapshot timestamp, then cancels', async ({
    page,
  }) => {
    await openSnapshotDialog(page)

    await page.getByTestId('snapshot-row-3').click()
    await page.getByTestId('snapshot-restore-button').click()

    const confirmDialog = page.getByTestId('confirm-dialog')
    await expect(confirmDialog).toBeVisible()
    await expect(confirmDialog).toContainText('Restore this snapshot?')
    await expect(confirmDialog).toContainText(SELECTED_SNAPSHOT_CREATED_YEAR)

    await page.getByTestId('confirm-cancel-button').click()
    await expect(confirmDialog).toBeHidden()
    await expect(page.getByTestId('snapshot-dialog')).toBeVisible()
  })

  test('create opens a non-destructive confirmation, then cancels', async ({ page }) => {
    await openSnapshotDialog(page)

    await page.getByTestId('snapshot-create-button').click()

    const confirmDialog = page.getByTestId('confirm-dialog')
    await expect(confirmDialog).toBeVisible()
    await expect(confirmDialog).toContainText('Create snapshot?')
    await expect(page.getByTestId('confirm-confirm-button')).toContainText('Create snapshot')

    await page.getByTestId('confirm-cancel-button').click()
    await expect(confirmDialog).toBeHidden()
    await expect(page.getByTestId('snapshot-dialog')).toBeVisible()
  })

  test('delete opens a confirmation after revealing the row delete button, then cancels', async ({
    page,
  }) => {
    await openSnapshotDialog(page)

    const row = page.getByTestId('snapshot-row-1')
    await row.hover()
    const deleteButton = page.getByTestId('snapshot-delete-1')
    await deleteButton.click()

    const confirmDialog = page.getByTestId('confirm-dialog')
    await expect(confirmDialog).toBeVisible()
    await expect(confirmDialog).toContainText('Delete snapshot?')

    await page.getByTestId('confirm-cancel-button').click()
    await expect(confirmDialog).toBeHidden()
    await expect(page.getByTestId('snapshot-dialog')).toBeVisible()
  })

  test('shows the empty state when there are no snapshots', async ({ page }) => {
    await overrideSnapshotList(page, [])
    await openSnapshotDialog(page)

    await expect(page.getByText('No snapshots yet.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Create your first snapshot' })).toBeVisible()
  })
})
