import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { ipc } from '../ipc-mock'
import { settingsWith } from '../helpers/settings-test-utils'
import { withoutTauriInternals } from '../helpers/tauri-window-test-utils'
import { TEST_CONNECTION_ID } from '../helpers/test-constants'
import {
  useAiMemoryStore,
  initAiMemoryStore,
  _resetAiMemoryStoreForTest,
} from '../../stores/ai-memory-store'
import { useSettingsStore } from '../../stores/settings-store'
import { putReembedStatus } from '../../stores/ai-memory-store/ai-memory-reducers'
import {
  CONNECTION_COMPLETE_EMBEDDING_EVENT,
  CONNECTION_DONE_EVENT,
  CONNECTION_ERROR_EVENT,
  CONNECTION_PROGRESS_EVENT,
  CONNECTION_RESTARTED_EVENT,
  EXPECTED_CONNECTION_PROGRESS_STATUS,
  EXPECTED_CONNECTION_RESTARTED_STATUS,
  EXPECTED_GLOBAL_PROGRESS_STATUS,
  EXPECTED_GROUP_TWO_STATUS,
  GLOBAL_PROGRESS_EVENT,
  GLOBAL_RUNNING_STATUS,
  GROUP_ONE_RUNNING_STATUS,
  GROUP_TWO_PROGRESS_EVENT,
  IDLE_REEMBED_STATUS,
  REDUCER_RUNNING_STATUS,
} from './ai-memory-store.fixtures'

const REEMBED_COMMAND = 'reembed_all_memories'
const REEMBED_PROGRESS_EVENT = 'ai-memory-reembed-progress'
const EMBEDDING_MODEL_SETTING_KEY = 'ai.embeddingModel'
const DONE_RESET_DELAY_MS = 2_000
const PAST_DONE_RESET_DELAY_MS = 3_000

describe('ai-memory-store', () => {
  beforeEach(() => {
    useAiMemoryStore.setState({ reembedStatus: {} })
  })

  it('initial state has empty reembedStatus', () => {
    const state = useAiMemoryStore.getState()
    expect(state.reembedStatus).toEqual({})
  })

  it('setReembedStatus sets running status keyed by owner', () => {
    useAiMemoryStore.getState().setReembedStatus('global', GLOBAL_RUNNING_STATUS)
    const status = useAiMemoryStore.getState().reembedStatus['global']
    expect(status).toEqual(GLOBAL_RUNNING_STATUS)
  })

  it('setReembedStatus resets to idle', () => {
    useAiMemoryStore.getState().setReembedStatus('group_g1', GROUP_ONE_RUNNING_STATUS)
    useAiMemoryStore.getState().setReembedStatus('group_g1', IDLE_REEMBED_STATUS)
    const status = useAiMemoryStore.getState().reembedStatus['group_g1']
    expect(status).toEqual(IDLE_REEMBED_STATUS)
  })
})

describe('initAiMemoryStore', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    _resetAiMemoryStoreForTest()
    useAiMemoryStore.setState({ reembedStatus: {} })
    ipc.override(REEMBED_COMMAND, () => undefined)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('is idempotent — second call is a no-op', async () => {
    let updates = 0
    const unsubscribe = useAiMemoryStore.subscribe(() => {
      updates += 1
    })

    initAiMemoryStore()
    initAiMemoryStore()

    await ipc.emit(REEMBED_PROGRESS_EVENT, GLOBAL_PROGRESS_EVENT)

    unsubscribe()

    expect(updates).toBe(1)
    expect(useAiMemoryStore.getState().reembedStatus['global']).toEqual(
      EXPECTED_GLOBAL_PROGRESS_STATUS
    )
  })

  it('registers event listener via listen — verifies via event delivery', async () => {
    initAiMemoryStore()

    await ipc.emit(REEMBED_PROGRESS_EVENT, GROUP_TWO_PROGRESS_EVENT)
    const status = useAiMemoryStore.getState().reembedStatus['group_g2']
    expect(status).toEqual(EXPECTED_GROUP_TWO_STATUS)
  })

  it('handles embedding phase event', async () => {
    initAiMemoryStore()
    await ipc.emit(REEMBED_PROGRESS_EVENT, CONNECTION_PROGRESS_EVENT)
    const status = useAiMemoryStore.getState().reembedStatus[TEST_CONNECTION_ID]
    expect(status).toEqual(EXPECTED_CONNECTION_PROGRESS_STATUS)
  })

  it('handles error phase event', async () => {
    initAiMemoryStore()
    await ipc.emit(REEMBED_PROGRESS_EVENT, CONNECTION_ERROR_EVENT)
    const status = useAiMemoryStore.getState().reembedStatus[TEST_CONNECTION_ID]
    expect(status).toEqual(IDLE_REEMBED_STATUS)
  })

  it('handles done phase event with delayed reset', async () => {
    initAiMemoryStore()
    await ipc.emit(REEMBED_PROGRESS_EVENT, CONNECTION_COMPLETE_EMBEDDING_EVENT)
    expect(useAiMemoryStore.getState().reembedStatus[TEST_CONNECTION_ID]?.status).toBe('running')

    await ipc.emit(REEMBED_PROGRESS_EVENT, CONNECTION_DONE_EVENT)
    expect(useAiMemoryStore.getState().reembedStatus[TEST_CONNECTION_ID]?.status).toBe('running')

    vi.advanceTimersByTime(DONE_RESET_DELAY_MS)
    const status = useAiMemoryStore.getState().reembedStatus[TEST_CONNECTION_ID]
    expect(status).toEqual(IDLE_REEMBED_STATUS)
  })

  it('cancelResetTimer clears previous done timer on new event', async () => {
    initAiMemoryStore()
    await ipc.emit(REEMBED_PROGRESS_EVENT, CONNECTION_DONE_EVENT)
    await ipc.emit(REEMBED_PROGRESS_EVENT, CONNECTION_RESTARTED_EVENT)
    vi.advanceTimersByTime(PAST_DONE_RESET_DELAY_MS)
    const status = useAiMemoryStore.getState().reembedStatus[TEST_CONNECTION_ID]
    expect(status).toEqual(EXPECTED_CONNECTION_RESTARTED_STATUS)
  })

  it('skips listen when hasTauriApis is false — event does not update state', async () => {
    withoutTauriInternals(() => {
      initAiMemoryStore()
    })

    await ipc.emit(REEMBED_PROGRESS_EVENT, CONNECTION_PROGRESS_EVENT)
    expect(useAiMemoryStore.getState().reembedStatus[TEST_CONNECTION_ID]).toBeUndefined()
  })

  it('model change triggers a single reembedAllMemories call', async () => {
    vi.useRealTimers()

    useSettingsStore.setState({
      settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: 'model-a' }),
    })

    initAiMemoryStore()

    useSettingsStore.setState({
      settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: 'model-b' }),
    })

    await vi.waitFor(() => {
      expect(ipc.calls(REEMBED_COMMAND)).toEqual([{}])
    })
  })

  it('model change does not trigger when new model is null', async () => {
    vi.useRealTimers()

    useSettingsStore.setState({
      settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: 'model-a' }),
    })

    initAiMemoryStore()
    ipc.reset()
    ipc.override(REEMBED_COMMAND, () => undefined)

    useSettingsStore.setState({ settings: {} })

    expect(ipc.calls(REEMBED_COMMAND)).toEqual([])
  })

  it('model change handles reembed error gracefully', async () => {
    vi.useRealTimers()
    ipc.override(REEMBED_COMMAND, () => {
      throw new Error('network error')
    })

    useSettingsStore.setState({
      settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: 'model-a' }),
    })

    initAiMemoryStore()

    useSettingsStore.setState({
      settings: settingsWith({ [EMBEDDING_MODEL_SETTING_KEY]: 'model-d' }),
    })

    await vi.waitFor(() => {
      const logCalls = ipc.payloads<{ level?: string; message?: string }>('log_frontend')
      const hasReembedError = logCalls.some(
        (call) => call.level === 'error' && String(call.message ?? '').includes('Re-embed failed')
      )
      expect(hasReembedError).toBe(true)
    })
  })
})

describe('ai memory reducers', () => {
  describe('ai memory reducers', () => {
    it('stores the re-embed status of one owner and keeps the others', () => {
      const updated = putReembedStatus(
        { reembedStatus: { global: IDLE_REEMBED_STATUS } },
        { ownerKey: TEST_CONNECTION_ID, status: REDUCER_RUNNING_STATUS }
      )
      expect(updated.reembedStatus).toEqual({
        global: IDLE_REEMBED_STATUS,
        [TEST_CONNECTION_ID]: REDUCER_RUNNING_STATUS,
      })
    })
  })
})
