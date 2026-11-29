import { expect, type Page } from '@playwright/test'
import {
  APP_READY_MS,
  activePinnedTab,
  applyFixtureOverrides,
  connectToSample,
  getColumnIndexByName,
  mergeWindowStoreState,
  openTableDataTab,
  openTableDesignerTab,
  readWindowStore,
  SAMPLE_DATABASE,
  SAMPLE_SESSION_ID,
  setWindowGlobal,
  waitForGlideGrid,
  waitForSemanticHighlighting,
} from '../helpers'
import { clickGlideCell, dblClickGlideCell, getGlideGridGeometry } from '../glide-grid-helpers'
import { openQueryEditorTab, setActiveQueryContent } from '../query-editor-helpers'
import { BLOB_VIEWER_SCREENSHOT_STATES } from '../../src/tests/playwright-fixtures/blob-value'
import {
  COPY_TO_HOST_PROGRESS_FIXTURE,
  COPY_TO_HOST_TARGET_CONNECTIONS,
} from './scenarios.fixtures'

const FAST_POLL_INTERVAL_MS = 16
const MEDIUM_POLL_INTERVAL_MS = 32
const SLOW_POLL_INTERVAL_MS = 50
export const BOTTOM_PANEL_POLL_INTERVALS_MS = [
  FAST_POLL_INTERVAL_MS,
  MEDIUM_POLL_INTERVAL_MS,
  SLOW_POLL_INTERVAL_MS,
]
const FIXED_PROCESSLIST_REFRESH_YEAR = 2025
const FIXED_PROCESSLIST_REFRESH_MONTH_INDEX = 0
const FIXED_PROCESSLIST_REFRESH_DAY = 1
const FIXED_PROCESSLIST_REFRESH_HOUR = 12
const FIXED_PROCESSLIST_REFRESH_MINUTE = 34
const FIXED_PROCESSLIST_REFRESH_SECOND = 56
export const DEFAULT_MIN_GRID_HEIGHT_PX = 120

export const MULTI_RESULT_SQL =
  "SELECT id, name FROM users;\nSELECT product_id, price FROM products;\nUPDATE users SET status = 'active' WHERE id = 1;"

export async function seedCopyToHostTargets(page: Page): Promise<void> {
  const existing = await readWindowStore<{ savedConnections: Array<Record<string, unknown>> }>(
    page,
    '__connectionStore__'
  )
  const writableTarget = COPY_TO_HOST_TARGET_CONNECTIONS[0]
  await mergeWindowStoreState(page, {
    storeName: '__connectionStore__',
    patch: { savedConnections: [...existing.savedConnections, ...COPY_TO_HOST_TARGET_CONNECTIONS] },
    mergeRecords: {
      activeConnections: {
        'session-copy-target': {
          id: 'session-copy-target',
          profile: writableTarget,
          status: 'connected',
          serverVersion: '8.0.33-mock',
        },
      },
    },
  })
}

async function configureCopyToHostFixtures(
  page: Page,
  mode: 'default' | 'progress'
): Promise<void> {
  await applyFixtureOverrides(page, {
    reset: true,
    overrides:
      mode === 'progress'
        ? [
            { domain: 'copyToHostStart', key: 'default', data: 'copy-job-progress' },
            {
              domain: 'copyProgress',
              key: 'copy-job-progress',
              data: COPY_TO_HOST_PROGRESS_FIXTURE,
            },
          ]
        : [],
  })
}

export async function openCopyToHostDialog(
  page: Page,
  source: 'database' | 'table',
  fixtureMode: 'default' | 'progress' = 'default'
): Promise<void> {
  await connectToSample(page)
  await seedCopyToHostTargets(page)
  await configureCopyToHostFixtures(page, fixtureMode)

  const objectBrowser = page.getByTestId('object-browser')
  const objectTree = objectBrowser.getByRole('tree')
  await expect(objectTree.getByText(SAMPLE_DATABASE)).toBeVisible()
  await objectTree.getByText(SAMPLE_DATABASE).click()

  if (source === 'table') {
    await objectBrowser.getByText('Tables').click()
    await expect(objectBrowser.getByText('users')).toBeVisible()
    await objectBrowser.getByText('users').click({ button: 'right' })
  }
  if (source === 'database') {
    await objectTree.getByText(SAMPLE_DATABASE).click({ button: 'right' })
  }

  await expect(page.getByTestId('object-browser-context-menu')).toBeVisible()
  await page.getByTestId('ctx-copy-to-host').click()
  await expect(page.getByTestId('copy-to-host-dialog')).toBeVisible()
  await expect(page.getByTestId('copy-object-tree')).toBeVisible()
}

export async function chooseCopyToHostTarget(page: Page): Promise<void> {
  await page.getByTestId('copy-target-connection').click()
  await page.getByTestId('copy-target-connection-option-conn-playwright-2').click()
  await page.getByTestId('copy-target-database').click()
  await page.getByTestId('copy-target-database-option-staging_db').click()
}

export async function openCommandPalette(page: Page): Promise<void> {
  await page.keyboard.press('F2')
  await expect(page.getByTestId('command-palette')).toBeVisible()
  await expect(page.getByTestId('command-palette-input')).toBeFocused()
}

export async function prepareCommandPalette(
  page: Page,
  options?: { recents?: string; delayMs?: number }
): Promise<void> {
  await applyFixtureOverrides(page, {
    reset: true,
    overrides:
      options?.recents == null
        ? []
        : [{ domain: 'commandPaletteRecents', key: 'default', data: options.recents }],
  })
  await setWindowGlobal(page, '__PLAYWRIGHT_SCHEMA_METADATA_FULL_DELAY_MS__', options?.delayMs ?? 0)
  await connectToSample(page)
}

export async function openQueryEditorWithMultiResults(page: Page): Promise<void> {
  const tabId = await openQueryEditorTab(page, { waitForMonaco: false })
  await setActiveQueryContent(page, MULTI_RESULT_SQL, tabId)

  await page.getByTestId('toolbar-execute-all').click()

  await expect(page.getByTestId('result-sub-tabs')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('result-tab-0')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('result-tab-2')).toBeVisible({ timeout: APP_READY_MS })
  await waitForSemanticHighlighting(page)
}

export async function enableQueryResultEditMode(page: Page): Promise<void> {
  await expect(page.getByTestId('edit-mode-dropdown')).toBeVisible({ timeout: APP_READY_MS })
  await page.getByTestId('edit-mode-dropdown').click()
  await page.getByRole('option').nth(1).click()
  await expect(page.getByTestId('result-grid').locator('canvas').first()).toBeVisible({
    timeout: APP_READY_MS,
  })
}

export async function openBlobViewerFromTableData(
  page: Page,
  state?: 'null' | 'empty' | 'tooLarge'
): Promise<void> {
  await openTableDataTab(page, 'blob_sample')
  if (state) {
    await applyFixtureOverrides(page, {
      reset: true,
      overrides: [
        { domain: 'blobValue', key: 'photo', data: BLOB_VIEWER_SCREENSHOT_STATES[state] },
      ],
    })
  }
  const grid = page.getByTestId('table-data-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })
  await expect(grid.locator('canvas').first()).toBeVisible({ timeout: APP_READY_MS })

  const photoColIdx = await getColumnIndexByName(grid, 'photo')
  expect(photoColIdx).toBeGreaterThanOrEqual(0)
  const geometry = await getGlideGridGeometry(page, 'table-data-grid')
  await clickGlideCell(page, {
    testId: 'table-data-grid',
    colIdx: photoColIdx,
    rowIdx: 0,
    geometry: geometry,
  })
  await dblClickGlideCell(page, {
    testId: 'table-data-grid',
    colIdx: photoColIdx,
    rowIdx: 0,
    geometry: geometry,
  })

  await expect(page.getByTestId('blob-viewer-dialog')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('blob-loading')).toHaveCount(0, { timeout: APP_READY_MS })
}

export async function openProcessListTab(page: Page): Promise<void> {
  await connectToSample(page, { dismissToasts: true })
  await activePinnedTab(page, 'processlist').click()
  await waitForGlideGrid(page, 'processlist-grid-view')

  const fixedTimestamp = await page.evaluate(
    (parts) =>
      new Date(
        parts.year,
        parts.monthIndex,
        parts.day,
        parts.hour,
        parts.minute,
        parts.second
      ).getTime(),
    {
      year: FIXED_PROCESSLIST_REFRESH_YEAR,
      monthIndex: FIXED_PROCESSLIST_REFRESH_MONTH_INDEX,
      day: FIXED_PROCESSLIST_REFRESH_DAY,
      hour: FIXED_PROCESSLIST_REFRESH_HOUR,
      minute: FIXED_PROCESSLIST_REFRESH_MINUTE,
      second: FIXED_PROCESSLIST_REFRESH_SECOND,
    }
  )
  await mergeWindowStoreState(page, {
    storeName: '__processListStore__',
    mergeRecords: {
      lastRefreshedAtByConnection: { [SAMPLE_SESSION_ID]: fixedTimestamp },
      isFetchingByConnection: { [SAMPLE_SESSION_ID]: false },
      refreshIntervalMsByConnection: { [SAMPLE_SESSION_ID]: 0 },
    },
  })
}

export async function openUsersTableDesignerTab(page: Page): Promise<void> {
  await openTableDesignerTab(page)
  await expect(page.locator('input[value="username"]').first()).toBeVisible({
    timeout: APP_READY_MS,
  })
}
