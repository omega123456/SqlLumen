import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { resetWorkspaceStore } from '../../../helpers/workspace-test-utils'
import { useSettingsStore } from '../../../../stores/settings-store'
import { useTableDesignerStore } from '../../../../stores/table-designer-store'
import { useObjectEditorStore } from '../../../../stores/object-editor-store'

export function setUpWorkspaceTabsTest(): void {
  resetWorkspaceStore()
  useSettingsStore.setState((state) => ({
    settings: {
      ...state.settings,
      'results.tableTabsInBottomPanel': 'false',
    },
  }))
  useTableDesignerStore.setState({ tabs: {} })
  useObjectEditorStore.setState({ tabs: {} })
}

export async function chooseGroup(user: ReturnType<typeof userEvent.setup>, stackKey: string) {
  await user.click(screen.getByTestId(`workspace-group-rail-item-${stackKey}`))
}
