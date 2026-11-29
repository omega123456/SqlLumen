import { vi } from 'vitest'
import type { CellEditorBaseProps } from '../../../../components/shared/grid-cell-editors'
import { queryElement } from '../../../helpers/dom-test-utils'
import { makeCellEditorProps } from '../../../helpers/monaco-fakes'
import { TEST_TAB_ID } from '../../../helpers/test-constants'

export function gridCellInput(): HTMLInputElement {
  return queryElement(document, 'input[data-variant="gridCell"]', HTMLInputElement)
}

export function nullToggleButton(): HTMLButtonElement {
  return queryElement(document, '[data-null-toggle]', HTMLButtonElement)
}

export function gridEditorButton(): HTMLButtonElement {
  return queryElement(document, '[data-sqllumen-grid-editor]', HTMLButtonElement)
}

export function makeEditorProps(overrides: Partial<CellEditorBaseProps> = {}): CellEditorBaseProps {
  return makeCellEditorProps({
    tabId: TEST_TAB_ID,
    updateCellValue: vi.fn(),
    syncCellValue: vi.fn(),
    ...overrides,
  })
}
