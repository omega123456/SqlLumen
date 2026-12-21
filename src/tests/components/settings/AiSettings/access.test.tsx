import { beforeEach, describe, expect, it } from 'vitest'
import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AI_READ_TIMEOUT_SETTING, useSettingsStore } from '../../../../stores/settings-store'
import { pickDropdownOption } from '../../../helpers/dropdown-test-utils'
import { resetSettingsStore, settingsWith } from '../../../helpers/settings-test-utils'
import { ipc } from '../../../ipc-mock'
import {
  ACCESS_LABELS,
  ACCESS_REQUESTS,
  ASK_ACCESS,
  AUTO_ACCESS,
  DEFAULTS,
  FIELDS,
  READ_LIMITS,
  STEP_LIMIT,
} from './AiSettings.fixtures'
import { renderAiSettings, setupAiSettingsBeforeEach } from './test-helpers'

beforeEach(setupAiSettingsBeforeEach)

describe('AiSettings — database access', () => {
  it('maps the composer modes to read permissions and saves the selected defaults', async () => {
    await renderAiSettings()
    const access = screen.getByTestId(FIELDS.access)
    const timeout = screen.getByRole('spinbutton', { name: 'Read timeout (minutes)' })
    const cap = screen.getByRole('spinbutton', { name: 'Longest read you can approve (minutes)' })
    expect(access).toHaveTextContent(ACCESS_LABELS.off)
    expect(timeout).toBeDisabled()
    expect(timeout).toHaveDisplayValue(DEFAULTS.timeout)
    expect(cap).toBeDisabled()
    expect(cap).toHaveDisplayValue(DEFAULTS.maxTimeout)

    await pickDropdownOption(FIELDS.access, 'ask')
    expect(access).toHaveTextContent(ACCESS_LABELS.ask)
    expect(timeout).toBeEnabled()
    expect(timeout).toHaveAccessibleDescription('Stop a read after this many minutes. 1 to 10.')
    expect(cap).toBeEnabled()
    expect(cap).toHaveAccessibleDescription(
      'After a timeout, the assistant can ask to run the read once more for this long. Set it to the read timeout to turn this off. 1 to 30.'
    )
    expect(useSettingsStore.getState().pendingChanges).toEqual(ASK_ACCESS)

    await pickDropdownOption(FIELDS.access, 'auto')
    expect(access).toHaveTextContent(ACCESS_LABELS.auto)
    expect(useSettingsStore.getState().pendingChanges).toEqual(AUTO_ACCESS)
    expect(ipc.payloads('assistant_set_access_defaults')).toEqual([])
    await act(async () => useSettingsStore.getState().save())
    expect(ipc.payloads('assistant_set_access_defaults')).toEqual(ACCESS_REQUESTS)
  })

  it('validates the step limit even when reads are off', async () => {
    const user = userEvent.setup()
    await renderAiSettings()
    const steps = screen.getByTestId(FIELDS.steps)
    expect(steps).toBeEnabled()
    expect(steps).toHaveDisplayValue(STEP_LIMIT.defaultValue)

    await user.clear(steps)
    await user.type(steps, STEP_LIMIT.invalidValue)
    await user.tab()
    const errorId = `${FIELDS.steps}-error`
    expect(await screen.findByTestId(errorId)).toHaveTextContent(STEP_LIMIT.error)

    await user.clear(steps)
    await user.type(steps, STEP_LIMIT.validValue)
    await user.tab()
    expect(screen.queryByTestId(errorId)).not.toBeInTheDocument()
  })

  it('saves a valid timeout draft with reads off even when the unchanged cap is lower', async () => {
    const user = userEvent.setup()
    resetSettingsStore(settingsWith(ASK_ACCESS))
    await renderAiSettings()
    const timeout = screen.getByTestId(FIELDS.timeout)
    const capErrorId = `${FIELDS.maxTimeout}-error`
    const capError = 'Must be at least the read timeout (10 min).'
    await user.clear(timeout)
    await user.type(timeout, READ_LIMITS.validTimeout)
    expect(await screen.findByTestId(capErrorId)).toHaveTextContent(capError)

    await pickDropdownOption(FIELDS.access, 'off')
    expect(screen.queryByTestId(capErrorId)).not.toBeInTheDocument()
    await act(async () => useSettingsStore.getState().save())
    expect(ipc.payloads('set_setting')).toEqual([
      { key: AI_READ_TIMEOUT_SETTING, value: READ_LIMITS.validTimeout },
    ])
    expect(ipc.payloads('assistant_set_access_defaults')).toEqual([
      { allowSelect: false, requireApproval: true },
    ])

    await pickDropdownOption(FIELDS.access, 'ask')
    expect(await screen.findByTestId(capErrorId)).toHaveTextContent(capError)
  })

  it('discards invalid read limit drafts instead of saving them when reads are turned off', async () => {
    const user = userEvent.setup()
    resetSettingsStore(
      settingsWith({ ...ASK_ACCESS, [AI_READ_TIMEOUT_SETTING]: READ_LIMITS.committedTimeout })
    )
    await renderAiSettings()
    const timeout = screen.getByTestId(FIELDS.timeout)
    const cap = screen.getByTestId(FIELDS.maxTimeout)
    await user.clear(cap)
    await user.type(cap, READ_LIMITS.conflictingCap)
    await user.clear(timeout)
    await user.type(timeout, READ_LIMITS.invalidTimeout)
    await user.tab()
    expect(await screen.findByTestId(`${FIELDS.timeout}-error`)).toHaveTextContent(
      'Enter a whole number from 1 to 10.'
    )
    expect(screen.queryByTestId(`${FIELDS.maxTimeout}-error`)).not.toBeInTheDocument()

    await pickDropdownOption(FIELDS.access, 'off')
    expect(timeout).toHaveDisplayValue(READ_LIMITS.committedTimeout)
    expect(cap).toHaveDisplayValue(DEFAULTS.maxTimeout)
    expect(useSettingsStore.getState().validationErrors).toEqual({})
    await act(async () => useSettingsStore.getState().save())
    expect(ipc.payloads('set_setting')).toEqual([])
    expect(useSettingsStore.getState().isDirty).toBe(false)
  })
})
