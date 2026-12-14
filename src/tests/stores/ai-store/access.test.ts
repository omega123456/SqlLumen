import { beforeEach, describe, expect, it } from 'vitest'
import { ipc } from '../../ipc-mock'
import {
  ALLOW_SELECT_SETTING_KEY,
  REQUIRE_APPROVAL_SETTING_KEY,
  ACCESS_MODE_OVERRIDES,
  accessModeOf,
  applyAccessDefaults,
  changeChatAccess,
  defaultsFromSettings,
  loadAccessDefaults,
  withChatAccess,
} from '../../../stores/ai-store/access'
import {
  applySnapshot,
  resetAssistantStore,
  useAssistantStore,
} from '../../../stores/ai-store/sessions'
import {
  CHAT_1,
  CONN_A,
  DEFAULT_DEFAULTS,
  AUTO_READ_ACCESS,
  INHERITED_ACCESS,
  SELECT_ON_ACCESS,
  SELECT_ON_DEFAULTS,
  SESSION_A_SNAPSHOT,
} from './store.fixtures'

beforeEach(() => {
  resetAssistantStore()
})

describe('ai-store/access', () => {
  it('derives the access mode from effective access and reads setting defaults', () => {
    expect(accessModeOf(INHERITED_ACCESS)).toBe('off')
    expect(accessModeOf(SELECT_ON_ACCESS)).toBe('ask')
    expect(accessModeOf(AUTO_READ_ACCESS)).toBe('auto')
    expect(ACCESS_MODE_OVERRIDES).toEqual({
      off: { allowSelect: 'off', requireApproval: 'inherit' },
      ask: { allowSelect: 'on', requireApproval: 'on' },
      auto: { allowSelect: 'on', requireApproval: 'off' },
    })

    const values: Record<string, string> = {
      [ALLOW_SELECT_SETTING_KEY]: 'true',
      [REQUIRE_APPROVAL_SETTING_KEY]: 'false',
    }
    expect(defaultsFromSettings((key) => values[key] ?? '')).toEqual({
      allowSelect: true,
      requireApproval: false,
    })
  })

  it('updates one chat access override and refreshes on failure', async () => {
    applySnapshot({ connectionId: CONN_A, snapshot: SESSION_A_SNAPSHOT })
    ipc.override('assistant_set_chat_access', () => SELECT_ON_ACCESS)

    await changeChatAccess({
      connectionId: CONN_A,
      chatId: CHAT_1,
      overrides: SELECT_ON_ACCESS.overrides,
    })

    const updated = useAssistantStore.getState().connections[CONN_A].snapshot.chats[0]
    expect(updated.access).toEqual(SELECT_ON_ACCESS)

    const patched = withChatAccess(useAssistantStore.getState(), {
      chatId: CHAT_1,
      access: INHERITED_ACCESS,
    })
    expect(patched.connections[CONN_A].snapshot.chats[0].access).toEqual(INHERITED_ACCESS)

    ipc.override('assistant_set_chat_access', () => {
      throw new Error('Access denied')
    })
    ipc.override('assistant_session_snapshot', () => SESSION_A_SNAPSHOT)
    await changeChatAccess({
      connectionId: CONN_A,
      chatId: CHAT_1,
      overrides: SELECT_ON_ACCESS.overrides,
    })
    expect(useAssistantStore.getState().connectionErrors[CONN_A]).toBe('Access denied')

    await changeChatAccess({
      connectionId: 'missing',
      chatId: CHAT_1,
      overrides: SELECT_ON_ACCESS.overrides,
    })
  })

  it('loads and saves global access defaults and refreshes connected sessions', async () => {
    applySnapshot({ connectionId: CONN_A, snapshot: SESSION_A_SNAPSHOT })
    ipc.override('assistant_access_defaults', () => DEFAULT_DEFAULTS)
    ipc.override('assistant_set_access_defaults', () => SELECT_ON_DEFAULTS)
    ipc.override('assistant_session_snapshot', () => SESSION_A_SNAPSHOT)

    expect(await loadAccessDefaults()).toEqual(DEFAULT_DEFAULTS)
    expect(await applyAccessDefaults(SELECT_ON_DEFAULTS)).toEqual(SELECT_ON_DEFAULTS)
    expect(ipc.calls('assistant_session_snapshot')).toEqual([{ connectionId: CONN_A }])
  })
})
