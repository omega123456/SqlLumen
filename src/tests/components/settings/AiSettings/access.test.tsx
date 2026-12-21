import { beforeEach, describe, expect, it } from 'vitest'
import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useSettingsStore } from '../../../../stores/settings-store'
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
  INVALID_TIMEOUT,
  STEP_LIMIT,
  VALID_TIMEOUT,
} from './AiSettings.fixtures'
import { renderAiSettings, setupAiSettingsBeforeEach } from './test-helpers'

beforeEach(setupAiSettingsBeforeEach)

describe('AiSettings — database access', () => {
  it('maps the composer modes to read permissions and saves the selected defaults', async () => {
    await renderAiSettings()
    const access = screen.getByTestId(FIELDS.access)
    const timeout = screen.getByTestId(FIELDS.timeout)
    expect(access).toHaveTextContent(ACCESS_LABELS.off)
    expect(timeout).toBeDisabled()
    expect(timeout).toHaveDisplayValue(DEFAULTS.timeout)

    await pickDropdownOption(FIELDS.access, 'ask')
    expect(access).toHaveTextContent(ACCESS_LABELS.ask)
    expect(timeout).toBeEnabled()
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

  it('validates the read timeout and preserves the pending value when reads are turned off', async () => {
    const user = userEvent.setup()
    resetSettingsStore(settingsWith(ASK_ACCESS))
    await renderAiSettings()
    const timeout = screen.getByTestId(FIELDS.timeout)
    await user.clear(timeout)
    await user.type(timeout, INVALID_TIMEOUT)
    await user.tab()
    expect(await screen.findByTestId(`${FIELDS.timeout}-error`)).toBeInTheDocument()
    await user.clear(timeout)
    await user.type(timeout, VALID_TIMEOUT)
    await user.tab()
    expect(screen.queryByTestId(`${FIELDS.timeout}-error`)).not.toBeInTheDocument()

    await pickDropdownOption(FIELDS.access, 'off')
    expect(timeout).toBeDisabled()
    const { pendingChanges } = useSettingsStore.getState()
    expect(pendingChanges['ai.assistant.readTimeoutSeconds']).toBe(VALID_TIMEOUT)
    expect(pendingChanges['ai.assistant.allowSelect']).toBe('false')
  })
})
