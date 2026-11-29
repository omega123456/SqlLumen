import type { ReactElement } from 'react'
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryWorkspaceAiRail } from '../../../components/ai-panel/QueryWorkspaceAiRail'
import { AiDiffBridgeProvider } from '../../../components/query-editor/ai-diff-bridge-context'
import { useAiStore } from '../../../stores/ai-store'
import { makeAiTabState } from '../../helpers/ai-test-utils'
import { resetSettingsStore, settingsWith } from '../../helpers/settings-test-utils'
import { queryTab } from '../../helpers/workspace-tab-fixtures'
import { TEST_TAB_ID } from '../../helpers/test-constants'

const mockTab = queryTab(TEST_TAB_ID, 'Query 1')

function renderWithBridge(ui: ReactElement) {
  return render(<AiDiffBridgeProvider>{ui}</AiDiffBridgeProvider>)
}

beforeEach(() => {
  useAiStore.setState({ tabs: {} })
  resetSettingsStore(settingsWith({ 'ai.enabled': 'true' }))
})

describe('QueryWorkspaceAiRail', () => {
  it('renders the icon rail', () => {
    renderWithBridge(<QueryWorkspaceAiRail tab={mockTab} />)
    expect(screen.getByTestId('ai-workspace-sidebar')).toBeInTheDocument()
    expect(screen.getByTestId('ai-workspace-rail')).toBeInTheDocument()
    expect(screen.getByTestId('ai-sidebar-expand')).toBeInTheDocument()
  })

  it('opens the AI panel in the store when the rail button is clicked', async () => {
    const user = userEvent.setup()
    useAiStore.setState({
      tabs: {
        [TEST_TAB_ID]: makeAiTabState(),
      },
    })
    renderWithBridge(<QueryWorkspaceAiRail tab={mockTab} />)
    await user.click(screen.getByTestId('ai-sidebar-expand'))
    expect(useAiStore.getState().tabs[TEST_TAB_ID]?.isPanelOpen).toBe(true)
  })
})
