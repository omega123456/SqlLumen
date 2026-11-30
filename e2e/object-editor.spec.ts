import { test, expect, type Page } from '@playwright/test'
import {
  activeGroupRailItem,
  activeWorkspaceTabMembers,
  APP_READY_MS,
  callWindowStore,
  connectToSample,
  dismissAllToasts,
  openWorkspaceTab,
  readWindowStore,
  SAMPLE_DATABASE,
  SAMPLE_SESSION_ID,
  waitForApp,
} from './helpers'
import { activePanel } from './query-editor-helpers'

const MOCK_PROCEDURE_NAME = 'sp_get_orders'
const MOCK_VIEW_NAME = 'user_stats_view'

async function expandCategory(page: Page, categoryLabel: string) {
  await page
    .getByTestId('object-browser')
    .getByRole('tree')
    .getByText(SAMPLE_DATABASE)
    .first()
    .click()
  await expect(page.getByTestId('object-browser').getByText('Tables')).toBeVisible({
    timeout: APP_READY_MS,
  })

  await page.getByTestId('object-browser').getByText(categoryLabel, { exact: true }).click()
}

async function openObjectEditorTab(
  page: Page,
  opts: {
    objectName: string
    objectType: string
    mode: 'create' | 'alter'
    databaseName?: string
  }
) {
  const { objectName, objectType, mode, databaseName = SAMPLE_DATABASE } = opts
  const typeLabels: Record<string, string> = {
    procedure: 'Stored Procedure',
    function: 'Function',
    trigger: 'Trigger',
    event: 'Event',
    view: 'View',
  }
  const typeLabel = typeLabels[objectType] ?? objectType
  const label = mode === 'create' ? `New ${typeLabel}` : `${typeLabel}: ${objectName}`

  await openWorkspaceTab(page, {
    type: 'object-editor',
    label: label,
    connectionId: SAMPLE_SESSION_ID,
    databaseName: databaseName,
    objectName: objectName,
    objectType: objectType,
    mode: mode,
  })

  await expect(page.getByTestId('object-editor-tab')).toBeVisible({ timeout: APP_READY_MS })
}

test.describe('Object Editor', () => {
  test.beforeEach(async ({ page }) => {
    await waitForApp(page)
  })

  test('alter procedure — right-click procedure node opens object editor with DDL', async ({
    page,
  }) => {
    await connectToSample(page)
    await expandCategory(page, 'Procedures')

    const procNode = page.getByText(MOCK_PROCEDURE_NAME)
    await expect(procNode).toBeVisible({ timeout: APP_READY_MS })

    await procNode.click({ button: 'right' })
    await expect(page.getByTestId('object-browser-context-menu')).toBeVisible()

    await page.getByTestId('ctx-alter-procedure').click()

    await expect(page.getByTestId('object-editor-tab')).toBeVisible({ timeout: APP_READY_MS })

    await expect(page.getByTestId('object-editor-toolbar')).toBeVisible()

    const editorTab = page.getByTestId('object-editor-tab')
    await expect(editorTab).toContainText('CREATE PROCEDURE', { timeout: APP_READY_MS })
  })

  test('alter view — right-click view node opens object editor with DDL', async ({ page }) => {
    await connectToSample(page)
    await expandCategory(page, 'Views')

    const viewNode = page.getByText(MOCK_VIEW_NAME)
    await expect(viewNode).toBeVisible({ timeout: APP_READY_MS })

    await viewNode.click({ button: 'right' })
    await expect(page.getByTestId('object-browser-context-menu')).toBeVisible()

    await page.getByTestId('ctx-alter-view').click()

    await expect(page.getByTestId('object-editor-tab')).toBeVisible({ timeout: APP_READY_MS })
    await expect(page.getByTestId('object-editor-toolbar')).toBeVisible()

    const editorTab = page.getByTestId('object-editor-tab')
    await expect(editorTab).toContainText('CREATE', { timeout: APP_READY_MS })
  })

  test('execute procedure — right-click procedure opens query tab with CALL', async ({ page }) => {
    await connectToSample(page)
    await expandCategory(page, 'Procedures')

    const procNode = page.getByText(MOCK_PROCEDURE_NAME)
    await expect(procNode).toBeVisible({ timeout: APP_READY_MS })

    await procNode.click({ button: 'right' })
    await expect(page.getByTestId('object-browser-context-menu')).toBeVisible()

    await page.getByTestId('ctx-execute').click()

    await expect(activePanel(page).getByTestId('query-editor-tab')).toBeVisible({
      timeout: APP_READY_MS,
    })

    await expect(activeGroupRailItem(page, 'queries')).toHaveAttribute('aria-selected', 'true', {
      timeout: APP_READY_MS,
    })
    await expect(activeWorkspaceTabMembers(page)).toContainText('Execute:', {
      timeout: APP_READY_MS,
    })

    const queryEditorTab = activePanel(page).getByTestId('query-editor-tab')
    await expect(queryEditorTab).toContainText('CALL', { timeout: APP_READY_MS })
  })

  test('execute function — right-click function opens query tab with SELECT', async ({ page }) => {
    await connectToSample(page)
    await expandCategory(page, 'Functions')

    const funcNode = page.getByText('fn_calculate_total')
    await expect(funcNode).toBeVisible({ timeout: APP_READY_MS })

    await funcNode.click({ button: 'right' })
    await expect(page.getByTestId('object-browser-context-menu')).toBeVisible()

    await page.getByTestId('ctx-execute').click()

    await expect(activePanel(page).getByTestId('query-editor-tab')).toBeVisible({
      timeout: APP_READY_MS,
    })

    const queryEditorTab = activePanel(page).getByTestId('query-editor-tab')
    await expect(queryEditorTab).toContainText('SELECT', { timeout: APP_READY_MS })
  })

  test('drop procedure — confirmation dialog appears and drop succeeds', async ({ page }) => {
    await connectToSample(page)
    await expandCategory(page, 'Procedures')

    const procNode = page.getByText(MOCK_PROCEDURE_NAME)
    await expect(procNode).toBeVisible({ timeout: APP_READY_MS })

    await procNode.click({ button: 'right' })
    await expect(page.getByTestId('object-browser-context-menu')).toBeVisible()

    await page.getByTestId('ctx-drop-procedure').click()

    await expect(page.getByTestId('confirm-dialog')).toBeVisible({ timeout: APP_READY_MS })

    const confirmBtn = page
      .getByTestId('confirm-dialog')
      .getByRole('button', { name: /confirm|drop|yes/i })
    await confirmBtn.click()

    await expect(page.getByTestId('confirm-dialog')).not.toBeVisible({ timeout: APP_READY_MS })

    await dismissAllToasts(page)
  })

  test('dirty state — closing tab shows unsaved changes dialog', async ({ page }) => {
    await connectToSample(page)

    await openObjectEditorTab(page, {
      objectName: MOCK_PROCEDURE_NAME,
      objectType: 'procedure',
      mode: 'alter',
    })

    await expect(page.getByTestId('object-editor-toolbar')).toBeVisible({ timeout: APP_READY_MS })
    await expect(page.getByTestId('object-editor-tab')).toContainText('CREATE PROCEDURE', {
      timeout: APP_READY_MS,
    })

    const workspace = await readWindowStore<{
      tabsByConnection: Record<string, Array<{ id: string; type: string }>>
    }>(page, '__workspaceStore__')
    const activeTabs = workspace.tabsByConnection[SAMPLE_SESSION_ID] ?? []
    const objEditorTab = activeTabs.find((tab) => tab.type === 'object-editor')
    if (!objEditorTab) throw new Error('No object editor tab found')

    await callWindowStore(page, {
      storeName: '__objectEditorStore__',
      action: 'setContent',
      args: [objEditorTab.id, '-- modified content'],
    })

    await callWindowStore(page, {
      storeName: '__workspaceStore__',
      action: 'closeTab',
      args: [SAMPLE_SESSION_ID, objEditorTab.id],
    })

    await expect(page.getByTestId('unsaved-changes-dialog')).toBeVisible({ timeout: APP_READY_MS })
  })

  test('create procedure from category — right-click Procedures category opens editor with template', async ({
    page,
  }) => {
    await connectToSample(page)

    await page
      .getByTestId('object-browser')
      .getByRole('tree')
      .getByText(SAMPLE_DATABASE)
      .first()
      .click()
    await expect(page.getByText('Procedures')).toBeVisible({ timeout: APP_READY_MS })

    await page.getByText('Procedures', { exact: true }).click({ button: 'right' })
    await expect(page.getByTestId('object-browser-context-menu')).toBeVisible()

    await page.getByTestId('ctx-create-procedure').click()

    await expect(page.getByTestId('object-editor-tab')).toBeVisible({ timeout: APP_READY_MS })
    await expect(page.getByTestId('object-editor-toolbar')).toBeVisible()

    await expect(page.getByTestId('object-editor-toolbar')).toContainText('New', {
      timeout: APP_READY_MS,
    })

    const editorTab = page.getByTestId('object-editor-tab')
    await expect(editorTab).toContainText('CREATE PROCEDURE', { timeout: APP_READY_MS })
  })

  test('create view from database — right-click database node opens editor with template', async ({
    page,
  }) => {
    await connectToSample(page)

    const dbNode = page
      .getByTestId('object-browser')
      .getByRole('tree')
      .getByText(SAMPLE_DATABASE)
      .first()
    await dbNode.click({ button: 'right' })
    await expect(page.getByTestId('object-browser-context-menu')).toBeVisible()

    await page.getByTestId('ctx-create-view').click()

    await expect(page.getByTestId('object-editor-tab')).toBeVisible({ timeout: APP_READY_MS })
    await expect(page.getByTestId('object-editor-toolbar')).toBeVisible()

    await expect(page.getByTestId('object-editor-toolbar')).toContainText('New', {
      timeout: APP_READY_MS,
    })

    const editorTab = page.getByTestId('object-editor-tab')
    await expect(editorTab).toContainText('CREATE VIEW', { timeout: APP_READY_MS })
  })
})
