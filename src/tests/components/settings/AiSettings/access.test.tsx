import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AssistantAccess } from '../../../../components/settings/ai-settings/AssistantAccess'
import { useSettingsStore } from '../../../../stores/settings-store'
import {
  ALLOW_SELECT_SETTING_KEY,
  REQUIRE_APPROVAL_SETTING_KEY,
} from '../../../../stores/ai-store/access'
import { ipc } from '../../../ipc-mock'
import { resetSettingsStore, settingsWith } from '../../../helpers/settings-test-utils'

beforeEach(() => {
  resetSettingsStore(
    settingsWith({
      'ai.enabled': 'true',
      [ALLOW_SELECT_SETTING_KEY]: 'false',
      [REQUIRE_APPROVAL_SETTING_KEY]: 'true',
    })
  )
})

describe('AiSettings — AssistantAccess', () => {
  it('defaults to SELECT off and approval on, stages pending changes and saves via access defaults IPC', async () => {
    const user = userEvent.setup()
    render(<AssistantAccess aiEnabled={true} />)

    const allowSelect = screen
      .getByTestId('settings-ai-allow-select')
      .querySelector('input[type="checkbox"]') as HTMLInputElement
    const requireApproval = screen
      .getByTestId('settings-ai-require-approval')
      .querySelector('input[type="checkbox"]') as HTMLInputElement

    expect(allowSelect.checked).toBe(false)
    expect(requireApproval.checked).toBe(true)

    await user.click(allowSelect)
    expect(useSettingsStore.getState().pendingChanges[ALLOW_SELECT_SETTING_KEY]).toBe('true')

    await useSettingsStore.getState().save()
    await waitFor(() => {
      expect(ipc.payloads('assistant_set_access_defaults')).toEqual([
        { allowSelect: true, requireApproval: true },
      ])
    })
  })

  it('disables switches when AI is disabled', () => {
    render(<AssistantAccess aiEnabled={false} />)
    const allowSelect = screen
      .getByTestId('settings-ai-allow-select')
      .querySelector('input[type="checkbox"]') as HTMLInputElement
    const requireApproval = screen
      .getByTestId('settings-ai-require-approval')
      .querySelector('input[type="checkbox"]') as HTMLInputElement

    expect(allowSelect).toBeDisabled()
    expect(requireApproval).toBeDisabled()
  })
})
