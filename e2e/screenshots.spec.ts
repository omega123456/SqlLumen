import { test } from '@playwright/test'
import { waitForApp } from './helpers'
import { SCREENSHOT_THEMES, ensureTheme, installFixedScreenshotDate } from './screenshots/helpers'
import {
  captureConnectionsPageFull,
  captureToastStack,
  captureConnectionProfileEditing,
  captureConnectionProfileReading,
  captureConnectionUrlReview,
  captureColorPickerPopover,
  captureSslModeDropdown,
  captureGlobalContextMenu,
  captureStatusBarIndexing,
  captureConnectionTabBarTwoSessions,
  captureObjectBrowserConnected,
  captureConnectionHeader,
} from './screenshots/connections-and-chrome'
import {
  captureSchemaInfoDdl,
  captureWorkspaceTabsStrip,
  captureWorkspaceAreaSchemaInfo,
  captureObjectBrowserTableContextMenu,
  captureConfirmDialogDropDatabase,
  captureCreateDatabaseDialog,
  captureCopyToHostDialogOptions,
  captureSqlDumpDialog,
  captureSqlImportDialogRunning,
  captureSnapshotDialogPopulated,
  captureCommandPaletteResults,
} from './screenshots/workspace-and-dialogs'
import {
  captureFullAppLayoutQueryEditorResults,
  captureInfoBarResultPanelQueryError,
  captureResultFormViewFormViewEditModeEditable,
  captureResultTextViewTextView,
  captureExportDialogOpen,
  captureResultGridViewEnumDropdownOpen,
  captureResultToolbarFilterActiveQueryResult,
  captureMultiResultTabs3ResultTabs,
  captureQueryEditorTabCombinedBottomPanelResultsScoped,
} from './screenshots/query-results-and-exports'
import {
  captureTableDataGridGridViewData,
  captureFkLookupDialogOpenDataLoadedOrdersTable,
  captureBlobViewerDialogEditModeImageTabTable,
  captureBaseFormViewViewEditButtonBesideBinary,
  captureTableDataFormViewFormViewRecord,
  captureTableDataToolbarToolbarControls,
  captureViewDataTabVIEWBadgeNo,
  captureTableDesignerTabColumnsView,
  captureFilterDialogConditions,
  captureObjectEditorTabAlterModeProcedureDDL,
  captureProcessListTabGridData,
} from './screenshots/table-data-and-designers'
import {
  captureHistoryFavoritesTabSplitPanelLayout,
  captureFavoriteDialogCreateNew,
  captureSettingsDialogAISection,
  captureAIPanelMessages,
  captureAIWorkspaceRailVisibleWhenAI,
  captureAssistantActivityFlyout,
  captureDiffOverlayAIProposedSQLChangeReview,
  captureDateTimePickerFormViewCalendarPopupOpen,
} from './screenshots/history-ai-and-pickers'
import {
  captureInstructionsSettings,
  captureSkillsSettings,
  captureSlashMenu,
} from './screenshots/ai-instructions-and-skills'

test.beforeEach(async ({ page }) => {
  await installFixedScreenshotDate(page)
})

for (const theme of SCREENSHOT_THEMES) {
  test.describe(`visual regression (${theme})`, () => {
    test.beforeEach(async ({ page }) => {
      await waitForApp(page)
      await ensureTheme(page, theme)
    })

    test('ConnectionsPage — full page', async ({ page }) => {
      await captureConnectionsPageFull(page, theme)
    })

    test('ToastViewport — stacked toasts (design reference)', async ({ page }) => {
      await captureToastStack(page, theme)
    })

    test('ConnectionProfile — editing Security after a test', async ({ page }) => {
      await captureConnectionProfileEditing(page, theme)
    })

    test('ConnectionProfile — reading', async ({ page }) => {
      await captureConnectionProfileReading(page, theme)
    })

    test('UrlReview — pasted connection URL', async ({ page }) => {
      await captureConnectionUrlReview(page, theme)
    })

    test('ColorPickerPopover — open', async ({ page }) => {
      await captureColorPickerPopover(page, theme)
    })

    test('Dropdown — SSL mode list open', async ({ page }) => {
      await captureSslModeDropdown(page, theme)
    })

    test('GlobalContextMenu — on host field', async ({ page }) => {
      await captureGlobalContextMenu(page, theme)
    })

    test('StatusBar — indexing indicator', async ({ page }) => {
      await captureStatusBarIndexing(page, theme)
    })

    test('ConnectionTabBar — two sessions (colour markers, active workspace edge)', async ({
      page,
    }) => {
      await captureConnectionTabBarTwoSessions(page, theme)
    })

    test('ObjectBrowser — connected sidebar with databases', async ({ page }) => {
      await captureObjectBrowserConnected(page, theme)
    })

    test('ConnectionHeader — connected header', async ({ page }) => {
      await captureConnectionHeader(page, theme)
    })

    test('SchemaInfoTab — DDL view', async ({ page }) => {
      await captureSchemaInfoDdl(page, theme)
    })

    test('WorkspaceTabs — strip above schema-info (multi-tab)', async ({ page }) => {
      await captureWorkspaceTabsStrip(page, theme)
    })

    test('WorkspaceArea — tabs + schema-info header region', async ({ page }) => {
      await captureWorkspaceAreaSchemaInfo(page, theme)
    })

    test('ObjectBrowserContextMenu — table node with design action', async ({ page }) => {
      await captureObjectBrowserTableContextMenu(page, theme)
    })

    test('ConfirmDialog — drop database confirmation', async ({ page }) => {
      await captureConfirmDialogDropDatabase(page, theme)
    })

    test('CreateDatabaseDialog — open', async ({ page }) => {
      await captureCreateDatabaseDialog(page, theme)
    })

    test('CopyToHostDialog — options expanded', async ({ page }) => {
      await captureCopyToHostDialogOptions(page, theme)
    })

    test('full app layout — query editor with results', async ({ page }) => {
      await captureFullAppLayoutQueryEditorResults(page, theme)
    })

    test('InfoBar — ResultPanel query error', async ({ page }) => {
      await captureInfoBarResultPanelQueryError(page, theme)
    })

    test('ResultFormView — form view in edit mode (editable vs non-editable fields)', async ({
      page,
    }) => {
      await captureResultFormViewFormViewEditModeEditable(page, theme)
    })

    test('ResultTextView — text view', async ({ page }) => {
      await captureResultTextViewTextView(page, theme)
    })

    test('ExportDialog — open', async ({ page }) => {
      await captureExportDialogOpen(page, theme)
    })

    test('SqlDumpDialog — open via context menu', async ({ page }) => {
      await captureSqlDumpDialog(page, theme)
    })

    test('SqlImportDialog — running state', async ({ page }) => {
      await captureSqlImportDialogRunning(page, theme)
    })

    test('TableDataGrid — grid view with data', async ({ page }) => {
      await captureTableDataGridGridViewData(page, theme)
    })

    test('FkLookupDialog — open with data loaded (orders table)', async ({ page }) => {
      await captureFkLookupDialogOpenDataLoadedOrdersTable(page, theme)
    })

    test('BlobViewerDialog — edit mode, Image tab (table-data)', async ({ page }) => {
      await captureBlobViewerDialogEditModeImageTabTable(page, theme)
    })

    test('BaseFormView — View/Edit button beside a binary field (table-data form view)', async ({
      page,
    }) => {
      await captureBaseFormViewViewEditButtonBesideBinary(page, theme)
    })

    test('TableDataFormView — form view with record', async ({ page }) => {
      await captureTableDataFormViewFormViewRecord(page, theme)
    })

    test('TableDataToolbar — toolbar controls', async ({ page }) => {
      await captureTableDataToolbarToolbarControls(page, theme)
    })

    test('view data tab — VIEW badge and no mutation buttons', async ({ page }) => {
      await captureViewDataTabVIEWBadgeNo(page, theme)
    })

    test('ResultGridView — enum dropdown open', async ({ page }) => {
      await captureResultGridViewEnumDropdownOpen(page, theme)
    })

    test('TableDesignerTab — columns view', async ({ page }) => {
      await captureTableDesignerTabColumnsView(page, theme)
    })

    test('FilterDialog — with conditions', async ({ page }) => {
      await captureFilterDialogConditions(page, theme)
    })

    test('result-toolbar-filter-active — query result toolbar with active filter', async ({
      page,
    }) => {
      await captureResultToolbarFilterActiveQueryResult(page, theme)
    })

    test('ObjectEditorTab — alter mode (procedure DDL)', async ({ page }) => {
      await captureObjectEditorTabAlterModeProcedureDDL(page, theme)
    })

    test('Multi-result tabs — 3 result tabs (2 SELECT + 1 DML)', async ({ page }) => {
      await captureMultiResultTabs3ResultTabs(page, theme)
    })

    test('SnapshotDialog — populated', async ({ page }) => {
      await captureSnapshotDialogPopulated(page, theme)
    })

    test('QueryEditorTab — combined bottom panel with results and scoped table-data tabs', async ({
      page,
    }) => {
      await captureQueryEditorTabCombinedBottomPanelResultsScoped(page, theme)
    })

    test('HistoryFavoritesTab — split-panel layout', async ({ page }) => {
      await captureHistoryFavoritesTabSplitPanelLayout(page, theme)
    })

    test('FavoriteDialog — create new', async ({ page }) => {
      await captureFavoriteDialogCreateNew(page)
    })

    test('SettingsDialog — AI section', async ({ page }) => {
      await captureSettingsDialogAISection(page, theme)
    })

    test('AI panel — with messages', async ({ page }) => {
      await captureAIPanelMessages(page, theme)
    })

    test('AI panel — / menu with commands and skills', async ({ page }) => {
      await captureSlashMenu(page, theme)
    })

    test('SettingsDialog — AI instructions', async ({ page }) => {
      await captureInstructionsSettings(page, theme)
    })

    test('SettingsDialog — AI skills', async ({ page }) => {
      await captureSkillsSettings(page, theme)
    })

    test('AI workspace rail — visible when AI enabled', async ({ page }) => {
      await captureAIWorkspaceRailVisibleWhenAI(page, theme)
    })

    test('Assistant activity — flyout', async ({ page }) => {
      await captureAssistantActivityFlyout(page, theme)
    })

    test('DiffOverlay — AI-proposed SQL change review', async ({ page }) => {
      await captureDiffOverlayAIProposedSQLChangeReview(page, theme)
    })

    test('ProcessListTab — grid with data', async ({ page }) => {
      await captureProcessListTabGridData(page, theme)
    })
  })
}

for (const theme of SCREENSHOT_THEMES) {
  test.describe(`command palette (${theme})`, () => {
    test('CommandPalette — active results', async ({ page }) => {
      await captureCommandPaletteResults(page, theme)
    })
  })
}

test.describe('Date picker', () => {
  for (const theme of SCREENSHOT_THEMES) {
    test.describe(`${theme} theme`, () => {
      test.beforeEach(async ({ page }) => {
        await waitForApp(page)
        await ensureTheme(page, theme)
      })

      test('DateTimePicker — Form View (calendar popup open)', async ({ page }) => {
        await captureDateTimePickerFormViewCalendarPopupOpen(page, theme)
      })
    })
  }
})
