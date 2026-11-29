import { describe, it, expect, vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { silenceConsole } from '../../helpers/console-test-utils'
import { settingsWith } from '../../helpers/settings-test-utils'
import { useSchemaIndexStore } from '../../../stores/schema-index-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { PROFILE_ONE, PROFILE_TWO } from './store.fixtures'
import {
  BUILD_SCHEMA_INDEX_COMMAND,
  EMBEDDING_MODEL_SETTING_KEY,
  GET_INDEX_STATUS_COMMAND,
  NO_OP_SETTLE_WAIT_MS,
  REBUILD_FAILURE_SETTLE_WAIT_MS,
  registerSchemaIndexSetup,
  SESSION_ONE,
  SESSION_TWO,
} from './test-helpers'

registerSchemaIndexSetup()

describe('useSchemaIndexStore settings subscription', () => {
  it('does not trigger rebuild when embedding model has not changed', async () => {
    useSettingsStore.setState({ settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: '' }) })

    useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
    await vi.waitFor(() => {
      expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([{ sessionId: SESSION_ONE }])
    })

    useSettingsStore.setState({ settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: '' }) })

    await new Promise((resolve) => setTimeout(resolve, NO_OP_SETTLE_WAIT_MS))

    expect(ipc.calls(BUILD_SCHEMA_INDEX_COMMAND)).toEqual([])
  })

  it('triggers rebuild for all sessions when embedding model changes', async () => {
    useSettingsStore.setState({ settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: '' }) })

    useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
    useSchemaIndexStore.getState().registerSession(SESSION_TWO, PROFILE_TWO)

    await vi.waitFor(() => {
      expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([
        { sessionId: SESSION_ONE },
        { sessionId: SESSION_TWO },
      ])
    })

    silenceConsole('error')

    useSettingsStore.setState({
      settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: 'new-model' }),
    })

    await vi.waitFor(() => {
      expect(ipc.calls(BUILD_SCHEMA_INDEX_COMMAND)).toEqual([
        { sessionId: SESSION_ONE },
        { sessionId: SESSION_TWO },
      ])
    })
  })

  it('cleans up subscription on last unregister and re-establishes on next register', async () => {
    useSettingsStore.setState({ settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: '' }) })

    useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
    await vi.waitFor(() => {
      expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([{ sessionId: SESSION_ONE }])
    })
    useSchemaIndexStore.getState().unregisterSession(SESSION_ONE)

    useSettingsStore.setState({
      settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: 'model-a' }),
    })
    await new Promise((resolve) => setTimeout(resolve, NO_OP_SETTLE_WAIT_MS))
    expect(ipc.calls(BUILD_SCHEMA_INDEX_COMMAND)).toEqual([])

    useSchemaIndexStore.getState().registerSession(SESSION_TWO, PROFILE_TWO)
    await vi.waitFor(() => {
      expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([
        { sessionId: SESSION_ONE },
        { sessionId: SESSION_TWO },
      ])
    })

    silenceConsole('error')

    useSettingsStore.setState({
      settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: 'model-b' }),
    })
    await vi.waitFor(() => {
      expect(ipc.calls(BUILD_SCHEMA_INDEX_COMMAND)).toEqual([{ sessionId: SESSION_TWO }])
    })
  })

  it('keeps subscription active when sessions remain after partial unregister', async () => {
    useSettingsStore.setState({ settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: '' }) })

    useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)
    useSchemaIndexStore.getState().registerSession(SESSION_TWO, PROFILE_TWO)
    await vi.waitFor(() => {
      expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([
        { sessionId: SESSION_ONE },
        { sessionId: SESSION_TWO },
      ])
    })

    useSchemaIndexStore.getState().unregisterSession(SESSION_ONE)

    silenceConsole('error')

    useSettingsStore.setState({
      settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: 'changed-model' }),
    })
    await vi.waitFor(() => {
      expect(ipc.calls(BUILD_SCHEMA_INDEX_COMMAND)).toEqual([{ sessionId: SESSION_TWO }])
    })
  })

  it('handles rebuild failure during model change gracefully', async () => {
    const consoleSpy = silenceConsole('error')
    ipc.override(BUILD_SCHEMA_INDEX_COMMAND, () => {
      throw new Error('Rebuild failed')
    })

    useSettingsStore.setState({ settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: '' }) })
    useSchemaIndexStore.getState().registerSession(SESSION_ONE, PROFILE_ONE)

    await vi.waitFor(() => {
      expect(ipc.calls(GET_INDEX_STATUS_COMMAND)).toEqual([{ sessionId: SESSION_ONE }])
    })

    useSettingsStore.setState({
      settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: 'another-model' }),
    })

    await new Promise((resolve) => setTimeout(resolve, REBUILD_FAILURE_SETTLE_WAIT_MS))
    expect(consoleSpy).not.toHaveBeenCalled()
  })
})
