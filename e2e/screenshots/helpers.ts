import { expect, type Locator, type Page } from '@playwright/test'
import {
  APP_READY_MS,
  activeWorkspaceTabs,
  callWindowStore,
  connectToSample,
  currentTheme,
  mergeWindowStoreState,
  openWorkspaceTab,
  overrideSavedConnections,
  SAMPLE_DATABASE,
  SAMPLE_SESSION_ID,
  type ThemeName,
} from '../helpers'
import { CONNECTIONS_BOARD_SCREENSHOT } from '../../src/tests/playwright-fixtures/connections'
import { STAGING_PROFILE } from './scenarios.fixtures'

export const SCREENSHOT_THEMES = ['light', 'dark'] as const
export const ORDERS_PROFILE_NAME = 'Orders primary'
export const FIXED_SCREENSHOT_DATE_ISO = '2026-06-08T12:00:00.000Z'
const MAX_THEME_TOGGLE_ATTEMPTS = 6
const DEFAULT_CLIP_PADDING_PX = 8

type BoundingBoxable = {
  boundingBox: () => Promise<{ x: number; y: number; width: number; height: number } | null>
}

export async function installFixedScreenshotDate(page: Page): Promise<void> {
  await page.addInitScript((fixedDateIso: string) => {
    const RealDate = Date
    const fixedTime = RealDate.parse(fixedDateIso)

    window.Date = new Proxy(RealDate, {
      construct: (target, args) =>
        Reflect.construct(target, args.length === 0 ? [fixedTime] : args),
      get: (target, property, receiver) =>
        property === 'now' ? () => fixedTime : Reflect.get(target, property, receiver),
    })
  }, FIXED_SCREENSHOT_DATE_ISO)
}

export async function ensureTheme(page: Page, theme: ThemeName): Promise<void> {
  for (let attempt = 0; attempt < MAX_THEME_TOGGLE_ATTEMPTS; attempt++) {
    if ((await currentTheme(page)) === theme) {
      return
    }
    await page.getByTestId('theme-toggle').click()
  }
  throw new Error(`Could not apply theme "${theme}"`)
}

export async function getUnionClip(
  page: Page,
  locators: BoundingBoxable[],
  padding = DEFAULT_CLIP_PADDING_PX
): Promise<{ x: number; y: number; width: number; height: number }> {
  const boxes = (await Promise.all(locators.map((locator) => locator.boundingBox()))).filter(
    (box): box is NonNullable<{ x: number; y: number; width: number; height: number }> =>
      box !== null
  )

  if (boxes.length === 0) {
    throw new Error('Could not compute screenshot clip: no visible bounding boxes found')
  }

  const viewport = page.viewportSize()
  if (!viewport) {
    throw new Error('Could not compute screenshot clip: missing viewport size')
  }

  const left = Math.max(0, Math.min(...boxes.map((box) => box.x)) - padding)
  const top = Math.max(0, Math.min(...boxes.map((box) => box.y)) - padding)
  const right = Math.min(
    viewport.width,
    Math.max(...boxes.map((box) => box.x + box.width)) + padding
  )
  const bottom = Math.min(
    viewport.height,
    Math.max(...boxes.map((box) => box.y + box.height)) + padding
  )

  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  }
}

export async function showDesignReferenceToasts(page: Page): Promise<void> {
  await callWindowStore(page, {
    storeName: '__toastStore__',
    action: 'showWarning',
    args: ['Update Available', 'SQL Architect v2.5.1 is ready for installation.'],
  })
  await callWindowStore(page, {
    storeName: '__toastStore__',
    action: 'showError',
    args: ['Authentication Error', 'Invalid credentials for user: admin@localhost'],
  })
  await callWindowStore(page, {
    storeName: '__toastStore__',
    action: 'showSuccess',
    args: ['Query Executed', 'Successfully retrieved 450 rows in 12ms.'],
  })
}

export async function openTwoConnectionSessionsFirstActive(page: Page): Promise<void> {
  await connectToSample(page)
  await mergeWindowStoreState(page, {
    storeName: '__connectionStore__',
    mergeRecords: {
      activeConnections: {
        'session-playwright-2': {
          id: 'session-playwright-2',
          profile: STAGING_PROFILE,
          status: 'connected',
          serverVersion: '8.0.33-mock',
        },
      },
    },
    patch: { activeTabId: SAMPLE_SESSION_ID },
  })
  await expect(
    page.getByTestId('connection-session-tab-session-playwright-2').getByText('Staging MySQL')
  ).toBeVisible()
  await expect(page.getByTestId(`connection-session-tab-${SAMPLE_SESSION_ID}`)).toHaveAttribute(
    'data-active',
    'true'
  )
}

export async function openSchemaInfoWithWorkspaceTabStrip(page: Page): Promise<void> {
  await connectToSample(page)
  await openWorkspaceTab(page, {
    type: 'table-data',
    label: `${SAMPLE_DATABASE}.orders`,
    connectionId: SAMPLE_SESSION_ID,
    databaseName: SAMPLE_DATABASE,
    objectName: 'orders',
    objectType: 'table',
  })
  await openWorkspaceTab(page, {
    type: 'schema-info',
    label: 'users',
    connectionId: SAMPLE_SESSION_ID,
    databaseName: SAMPLE_DATABASE,
    objectName: 'users',
    objectType: 'table',
  })
  await expect(activeWorkspaceTabs(page)).toBeVisible()
  await expect(page.getByTestId('schema-info-tab')).toBeVisible()
  await expect(page.getByTestId('stats-row')).toBeVisible()
}

export async function blurActiveElement(page: Page): Promise<void> {
  await page.evaluate(() => {
    const activeElement = document.activeElement
    if (activeElement instanceof HTMLElement) {
      activeElement.blur()
    }
  })
}

export async function resetChromeScrollPositions(page: Page): Promise<void> {
  await page.evaluate(() => {
    const objectBrowser = document.querySelector('[data-testid="object-browser-scroll"]')
    if (objectBrowser instanceof HTMLElement) {
      objectBrowser.scrollTop = 0
    }

    const activeElement = document.activeElement
    if (activeElement instanceof HTMLElement) {
      activeElement.blur()
    }

    window.scrollTo(0, 0)
  })

  await page.mouse.move(0, 0)
}

export async function showConnectionsBoard(page: Page): Promise<void> {
  await overrideSavedConnections(page, CONNECTIONS_BOARD_SCREENSHOT)
  await expect(
    page.getByRole('button', { name: `Connect to ${ORDERS_PROFILE_NAME}` }).first()
  ).toBeVisible({
    timeout: APP_READY_MS,
  })
}

export async function openBoardProfile(page: Page, profileName: string): Promise<void> {
  await showConnectionsBoard(page)
  await page
    .getByRole('button', { name: `Edit ${profileName}` })
    .first()
    .click()
  await expect(page.getByTestId('connection-profile')).toBeVisible({ timeout: APP_READY_MS })
}

export async function waitForAnimationsToFinish(locator: Locator): Promise<void> {
  await locator.evaluate(async (element) => {
    const animations = element.getAnimations({ subtree: true })
    await Promise.all(animations.map((animation) => animation.finished.catch(() => undefined)))
  })
}
