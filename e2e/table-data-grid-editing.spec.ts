import { test } from '@playwright/test'
import {
  assertEditingThenSelectingNextCell,
  assertGridTabCommitsAndMovesColumns,
  assertQueryResultKeepsHeaderIconWidthInEditMode,
  assertQueryResultKeyboardNavCopyCancelCommit,
  assertQueryResultTypingOpensEditorAndKeepsFocus,
  assertResultGridHeaderClicksCycleSort,
  assertTableDataAutoSizesColumns,
  assertTableDataEscapeRestoresOriginalValue,
  assertTableDataNullCellUsesNormalEditorColor,
  assertTableDataTypingOpensEditorAndKeepsFocus,
} from './table-data-grid-editing/cell-editing'
import {
  assertCalendarOpensFromNullNewRowAndAppliesDay,
  assertDatetimeEditorAppliesClickedDate,
  assertDatetimeEditorInputWidth,
  assertJsonEditorNullMarkerWithoutOutsideDismissal,
  assertJsonFormSurvivesSecondSwitchFromGrid,
  assertQueryResultFormToGridSwitchKeepsHeaderWidths,
  assertTableDataFkHeaderWidthSurvivesFormSwitch,
} from './table-data-grid-editing/datetime-json-and-forms'
import {
  assertQueryResultEnumEditorOpensDropdownOptions,
  assertTableDataEnumEditorAppliesClickedOption,
  assertTableDataEnumEditorFillsCellHeight,
  assertTableDataEnumEditorOpensDropdownTypeahead,
  assertTableDataEnumEditorOpensOnSelectedCellClick,
  assertTableDataEnumEditorOpensWithEnter,
  assertTableDataEnumEditorSupportsUppercaseTypeahead,
} from './table-data-grid-editing/enum-editors'
import {
  assertFilterDialogAddApplyBadgeAndClear,
  assertFkEllipsisOnSelectedCellSkipsInlineEditor,
  assertFkLookupOpensFromEllipsisAndF4,
  assertFkLookupOpensFromInlineEditorTrigger,
} from './table-data-grid-editing/fk-and-filter'
import { EDITING_ROUTES, JSON_FORM_ROUTES } from './table-data-grid-editing/helpers'

test('editing a cell then selecting the next cell requires re-activation to edit there', async ({
  page,
}) => {
  await assertEditingThenSelectingNextCell(page)
})

for (const route of EDITING_ROUTES) {
  test(`${route.name} grid Tab commits the open editor and moves between columns`, async ({
    page,
  }) => {
    await assertGridTabCommitsAndMovesColumns(page, route)
  })
}

test('table data grid typing on a selected cell opens the editor and keeps focus', async ({
  page,
}) => {
  await assertTableDataTypingOpensEditorAndKeepsFocus(page)
})

test('table data grid Escape after typing activation restores the original cell value', async ({
  page,
}) => {
  await assertTableDataEscapeRestoresOriginalValue(page)
})

test('table data grid typing into a NULL text cell uses the normal editor text color', async ({
  page,
}) => {
  await assertTableDataNullCellUsesNormalEditorColor(page)
})

test('table data grid auto-sizes columns from visible data by default', async ({ page }) => {
  await assertTableDataAutoSizesColumns(page)
})

test('table data FK header width survives form-to-grid switching without runtime errors', async ({
  page,
}) => {
  await assertTableDataFkHeaderWidthSurvivesFormSwitch(page)
})

test('table data datetime editor gives the input enough width for the full field value', async ({
  page,
}) => {
  await assertDatetimeEditorInputWidth(page)
})

test('table data datetime editor applies a clicked calendar date', async ({ page }) => {
  await assertDatetimeEditorAppliesClickedDate(page)
})

test('table data calendar opens from the NULL date cell of a blank new row and applies the picked day', async ({
  page,
}) => {
  await assertCalendarOpensFromNullNewRowAndAppliesDay(page)
})

for (const route of JSON_FORM_ROUTES) {
  test(`${route.name} form with JSON fields survives a second switch from the grid`, async ({
    page,
  }) => {
    await assertJsonFormSurvivesSecondSwitchFromGrid(page, route)
  })
}

test('table data JSON editor NULL marker sets null without outside-click dismissal', async ({
  page,
}) => {
  await assertJsonEditorNullMarkerWithoutOutsideDismissal(page)
})

test('table data enum editor fills the cell height and gives options comfortable sizing', async ({
  page,
}) => {
  await assertTableDataEnumEditorFillsCellHeight(page)
})

test('table data enum editor opens its dropdown and supports typeahead selection', async ({
  page,
}) => {
  await assertTableDataEnumEditorOpensDropdownTypeahead(page)
})

test('table data enum editor applies the clicked dropdown option', async ({ page }) => {
  await assertTableDataEnumEditorAppliesClickedOption(page)
})

test('table data enum editor opens when an already-selected enum cell is clicked', async ({
  page,
}) => {
  await assertTableDataEnumEditorOpensOnSelectedCellClick(page)
})

test('table data enum editor opens with Enter on the selected enum cell', async ({ page }) => {
  await assertTableDataEnumEditorOpensWithEnter(page)
})

test('table data enum editor supports uppercase letter typeahead selection', async ({ page }) => {
  await assertTableDataEnumEditorSupportsUppercaseTypeahead(page)
})

test('query result enum editor fills the overlay and opens usable dropdown options', async ({
  page,
}) => {
  await assertQueryResultEnumEditorOpensDropdownOptions(page)
})

test('query result grid typing on a selected cell opens the editor and keeps focus', async ({
  page,
}) => {
  await assertQueryResultTypingOpensEditorAndKeepsFocus(page)
})

test('query result grid keeps read-only header icon width when edit mode turns on', async ({
  page,
}) => {
  await assertQueryResultKeepsHeaderIconWidthInEditMode(page)
})

test('query result grid supports keyboard navigation, copy, edit cancel, and tab commit', async ({
  page,
}) => {
  await assertQueryResultKeyboardNavCopyCancelCommit(page)
})

test('result grid header clicks cycle sort ascending, descending, and clear', async ({ page }) => {
  await assertResultGridHeaderClicksCycleSort(page)
})

test('table data FK lookup opens from ellipsis click and F4 shortcut', async ({ page }) => {
  await assertFkLookupOpensFromEllipsisAndF4(page)
})

test('table data FK ellipsis on the selected cell does not open the inline editor', async ({
  page,
}) => {
  await assertFkEllipsisOnSelectedCellSkipsInlineEditor(page)
})

test('table data FK lookup opens from inline editor trigger', async ({ page }) => {
  await assertFkLookupOpensFromInlineEditorTrigger(page)
})

test('query result form-to-grid switch keeps header widths and avoids runtime errors', async ({
  page,
}) => {
  await assertQueryResultFormToGridSwitchKeepsHeaderWidths(page)
})

test('filter dialog — open, add conditions, apply, verify badge, and clear', async ({ page }) => {
  await assertFilterDialogAddApplyBadgeAndClear(page)
})
