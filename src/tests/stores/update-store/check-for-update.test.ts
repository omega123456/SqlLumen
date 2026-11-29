import { describe, expect, it, vi } from 'vitest'

import { ipc } from '../../ipc-mock'
import { useUpdateStore } from '../../../stores/update-store'
import { makeAvailableUpdateMetadata } from './store.fixtures'
import {
  overrideAvailableUpdate,
  registerUpdateStoreSetup,
  UPDATER_CHECK_COMMAND,
  UP_TO_DATE_BEFORE_EXPIRY_MS,
  UP_TO_DATE_DURATION_MS,
} from './test-helpers'

describe('useUpdateStore checkForUpdate', () => {
  registerUpdateStoreSetup()

  it('manual check sets available state when update exists', async () => {
    overrideAvailableUpdate()

    await useUpdateStore.getState().checkForUpdate(true)

    expect(ipc.calls(UPDATER_CHECK_COMMAND)).toEqual([{}])
    expect(useUpdateStore.getState()).toMatchObject({
      status: 'available',
      availableVersion: '2.0.0',
      errorMessage: null,
    })
    expect(useUpdateStore.getState().updateObject).not.toBeNull()
  })

  it('manual check errors set error state and message', async () => {
    ipc.override(UPDATER_CHECK_COMMAND, () => {
      throw new Error('manual failure')
    })

    await useUpdateStore.getState().checkForUpdate(true)

    expect(ipc.payloads('log_frontend')).toContainEqual({
      level: 'error',
      message: '[update-store] Manual update check failed: manual failure',
    })
    expect(useUpdateStore.getState()).toMatchObject({
      status: 'error',
      errorMessage: 'manual failure',
    })
  })

  it('manual check with no update shows up-to-date then returns to idle after 5 seconds', async () => {
    ipc.override(UPDATER_CHECK_COMMAND, () => null)

    await useUpdateStore.getState().checkForUpdate(true)
    expect(useUpdateStore.getState().status).toBe('up-to-date')

    await vi.advanceTimersByTimeAsync(UP_TO_DATE_BEFORE_EXPIRY_MS)
    expect(useUpdateStore.getState().status).toBe('up-to-date')

    await vi.advanceTimersByTimeAsync(1)
    expect(useUpdateStore.getState().status).toBe('idle')
  })

  it('automatic check with no update returns to idle directly', async () => {
    ipc.override(UPDATER_CHECK_COMMAND, () => null)

    await useUpdateStore.getState().checkForUpdate(false)

    expect(useUpdateStore.getState()).toMatchObject({
      status: 'idle',
      availableVersion: null,
      errorMessage: null,
    })
  })

  it('check from error state resets to checking and proceeds', async () => {
    useUpdateStore.setState({ status: 'error', errorMessage: 'previous failure' })
    ipc.override(UPDATER_CHECK_COMMAND, () => null)

    const pending = useUpdateStore.getState().checkForUpdate(true)
    expect(useUpdateStore.getState()).toMatchObject({ status: 'checking', errorMessage: null })

    await pending
    expect(useUpdateStore.getState().status).toBe('up-to-date')
  })

  it('ignores overlapping checks while already checking', async () => {
    let resolveCheck:
      | ((value: ReturnType<typeof makeAvailableUpdateMetadata> | null) => void)
      | undefined
    ipc.override(
      UPDATER_CHECK_COMMAND,
      () =>
        new Promise<ReturnType<typeof makeAvailableUpdateMetadata> | null>((resolve) => {
          resolveCheck = resolve
        })
    )

    const firstCheck = useUpdateStore.getState().checkForUpdate(true)
    const secondCheck = useUpdateStore.getState().checkForUpdate(true)

    expect(ipc.calls(UPDATER_CHECK_COMMAND)).toEqual([{}])

    resolveCheck?.(null)
    await firstCheck
    await secondCheck
  })

  it('ignores checks while installing', async () => {
    useUpdateStore.setState({ status: 'installing' })

    await useUpdateStore.getState().checkForUpdate(true)

    expect(ipc.calls(UPDATER_CHECK_COMMAND)).toEqual([])
  })

  it('cancels pending up-to-date timeout when a new check starts', async () => {
    ipc.override(UPDATER_CHECK_COMMAND, () => null)

    await useUpdateStore.getState().checkForUpdate(true)
    expect(useUpdateStore.getState().status).toBe('up-to-date')

    overrideAvailableUpdate('3.1.0')

    await useUpdateStore.getState().checkForUpdate(true)
    await vi.advanceTimersByTimeAsync(UP_TO_DATE_DURATION_MS)

    expect(useUpdateStore.getState().status).toBe('available')
    expect(useUpdateStore.getState().availableVersion).toBe('3.1.0')
  })

  it('allows re-checks when update is already available to catch newer versions', async () => {
    useUpdateStore.setState({ status: 'available', availableVersion: '1.2.3' })
    ipc.override(UPDATER_CHECK_COMMAND, () => makeAvailableUpdateMetadata('1.2.4'))

    await useUpdateStore.getState().checkForUpdate(false)

    expect(ipc.calls(UPDATER_CHECK_COMMAND)).toEqual([{}])
    expect(useUpdateStore.getState().availableVersion).toBe('1.2.4')
  })

  it('keeps cached update when re-check from available returns null', async () => {
    useUpdateStore.setState({ status: 'available', availableVersion: '1.2.3' })
    ipc.override(UPDATER_CHECK_COMMAND, () => null)

    await useUpdateStore.getState().checkForUpdate(false)

    expect(ipc.calls(UPDATER_CHECK_COMMAND)).toEqual([{}])
    expect(useUpdateStore.getState().status).toBe('available')
    expect(useUpdateStore.getState().availableVersion).toBe('1.2.3')
  })

  it('automatic check errors are logged and keep status idle', async () => {
    ipc.override(UPDATER_CHECK_COMMAND, () => {
      throw new Error('network down')
    })

    await useUpdateStore.getState().checkForUpdate(false)

    expect(ipc.payloads('log_frontend')).toContainEqual({
      level: 'error',
      message: '[update-store] Automatic update check failed: network down',
    })
    expect(useUpdateStore.getState()).toMatchObject({
      status: 'idle',
      errorMessage: null,
    })
  })
})
