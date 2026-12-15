import { expect, type Page } from '@playwright/test'
import { APP_READY_MS, connectToSample, dismissAllToasts, enableAiViaStore } from '../helpers'
import type { ThemeName } from '../helpers'
import { blurActiveElement, resetChromeScrollPositions } from './helpers'

const SLASH_QUERY = '/'

export async function captureSlashMenu(page: Page, theme: ThemeName): Promise<void> {
  await connectToSample(page)
  await enableAiViaStore(page)
  await page.getByTestId('ai-sidebar-expand').click()
  const panel = page.getByTestId('ai-panel')
  await expect(panel).toBeVisible({ timeout: APP_READY_MS })
  await expect(panel.getByTestId('ai-instructions-button')).toBeVisible({ timeout: APP_READY_MS })
  await panel.getByTestId('ai-chat-textarea').pressSequentially(SLASH_QUERY)
  await expect(panel.getByTestId('slash-command-item-check-naming')).toBeVisible()
  await dismissAllToasts(page)
  await resetChromeScrollPositions(page)
  await expect(panel).toHaveScreenshot(`ai-slash-menu-${theme}.png`, { animations: 'disabled' })
}

async function openAiSettingsPage(page: Page, section: string): Promise<void> {
  await connectToSample(page)
  await page.getByTestId('settings-button').click()
  await expect(page.getByTestId('settings-dialog')).toBeVisible({ timeout: APP_READY_MS })
  await page.getByTestId(`settings-nav-${section}`).click()
}

export async function captureInstructionsSettings(page: Page, theme: ThemeName): Promise<void> {
  await openAiSettingsPage(page, 'ai-instructions')
  await expect(page.getByTestId('ai-instructions-composed')).toBeVisible({
    timeout: APP_READY_MS,
  })
  await dismissAllToasts(page)
  await blurActiveElement(page)
  await expect(page.getByTestId('settings-dialog')).toHaveScreenshot(
    `settings-dialog-ai-instructions-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureSkillsSettings(page: Page, theme: ThemeName): Promise<void> {
  await openAiSettingsPage(page, 'ai-skills')
  await expect(page.getByTestId('ai-skill-row-global-explain-slow-query')).toHaveAttribute(
    'data-overridden',
    'true',
    { timeout: APP_READY_MS }
  )
  await dismissAllToasts(page)
  await blurActiveElement(page)
  await expect(page.getByTestId('settings-dialog')).toHaveScreenshot(
    `settings-dialog-ai-skills-${theme}.png`,
    { animations: 'disabled' }
  )
}
