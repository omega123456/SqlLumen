import { expect, test, type Page } from '@playwright/test'
import {
  APP_READY_MS,
  openTableDesignerTab,
  requireBoundingBox,
  requireViewportSize,
  waitForApp,
} from './helpers'

const COMPACT_VIEWPORT_WIDTH_PX = 1280
const COMPACT_VIEWPORT_HEIGHT_PX = 520
const COMPACT_DESIGNER_VIEWPORT = {
  width: COMPACT_VIEWPORT_WIDTH_PX,
  height: COMPACT_VIEWPORT_HEIGHT_PX,
}
const MAX_BELOW_TRIGGER_SPACE_PX = 120
const UPWARD_ANCHOR_TOLERANCE_PX = 2
const VIEWPORT_EDGE_TOLERANCE_PX = 1

async function openUsersTableDesigner(page: Page) {
  await openTableDesignerTab(page)
  await expect(page.getByTestId('column-type-4')).toBeVisible({ timeout: APP_READY_MS })
}

test('table designer type dropdown opens upward when the bottom row lacks space below', async ({
  page,
}) => {
  await page.setViewportSize(COMPACT_DESIGNER_VIEWPORT)
  await waitForApp(page)
  await openUsersTableDesigner(page)

  const scroller = page.getByTestId('column-editor-scroller')
  await expect(scroller).toBeVisible({ timeout: APP_READY_MS })
  await scroller.evaluate((element) => {
    element.scrollTop = element.scrollHeight
  })

  const input = page.getByTestId('column-type-4')

  await input.click()

  const dropdown = page.getByRole('listbox')
  await expect(dropdown).toBeVisible({ timeout: APP_READY_MS })

  const inputBoxAfterFocusScroll = await requireBoundingBox(input, 'column-type-4 input')
  const dropdownBox = await requireBoundingBox(dropdown, 'type dropdown listbox')
  const scrollerBox = await requireBoundingBox(scroller, 'column-editor-scroller')

  const scrollerBottom = scrollerBox.y + scrollerBox.height
  const inputBottom = inputBoxAfterFocusScroll.y + inputBoxAfterFocusScroll.height
  const spaceBelow = scrollerBottom - inputBottom

  expect(spaceBelow).toBeLessThan(MAX_BELOW_TRIGGER_SPACE_PX)
  expect(dropdownBox.y + dropdownBox.height).toBeLessThanOrEqual(
    inputBoxAfterFocusScroll.y + UPWARD_ANCHOR_TOLERANCE_PX
  )

  await expect(
    dropdown.evaluate((element) => element.parentElement === document.body)
  ).resolves.toBe(true)

  const viewport = requireViewportSize(page)
  expect(dropdownBox.y).toBeGreaterThanOrEqual(-VIEWPORT_EDGE_TOLERANCE_PX)
  expect(dropdownBox.y + dropdownBox.height).toBeLessThanOrEqual(
    viewport.height + VIEWPORT_EDGE_TOLERANCE_PX
  )
  expect(dropdownBox.x).toBeGreaterThanOrEqual(-VIEWPORT_EDGE_TOLERANCE_PX)
  expect(dropdownBox.x + dropdownBox.width).toBeLessThanOrEqual(
    viewport.width + VIEWPORT_EDGE_TOLERANCE_PX
  )
})

test('clicking a type option selects it instead of passing the click to the row', async ({
  page,
}) => {
  await waitForApp(page)
  await openUsersTableDesigner(page)

  const trigger = page.getByTestId('column-type-1')
  await trigger.click()
  await expect(page.getByRole('listbox')).toBeVisible({ timeout: APP_READY_MS })

  await page.getByTestId('column-type-1-option-MEDIUMTEXT').click()

  await expect(page.getByRole('listbox')).toBeHidden()
  await expect(trigger).toHaveText('MEDIUMTEXT')
})
