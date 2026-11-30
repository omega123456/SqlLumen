import { describe, it, expect, beforeEach } from 'vitest'
import { ipc } from '../ipc-mock'
import { silenceConsole } from '../helpers/console-test-utils'
import type { SessionState } from '../../lib/session-restore-commands'
import { saveSessionState, loadSessionState } from '../../lib/session-restore-commands'
import { TEST_TAB_ID } from '../helpers/test-constants'

const SESSION_STATE_SETTING_KEY = 'session.state'
const UNSUPPORTED_SESSION_VERSION = 99

let getSettingReturn: string | null = null

beforeEach(() => {
  getSettingReturn = null
  ipc.override('set_setting', () => null)
  ipc.override('get_setting', () => getSettingReturn)
})

describe('saveSessionState', () => {
  it('serializes state and calls set_setting with correct key', async () => {
    const state: SessionState = {
      version: 1,
      connections: [
        {
          profileId: 'profile-1',
          activeTabIndex: 0,
          tabs: [{ type: 'query-editor', tabId: TEST_TAB_ID, sql: 'SELECT 1', label: 'Query 1' }],
        },
      ],
    }

    await saveSessionState(state)

    const args = ipc.requirePayload<{ key: string; value: string }>('set_setting')
    expect(args.key).toBe(SESSION_STATE_SETTING_KEY)
    expect(JSON.parse(args.value)).toEqual(state)
  })

  it('serializes empty connections array', async () => {
    const state: SessionState = { version: 1, connections: [] }
    await saveSessionState(state)

    const args = ipc.requirePayload<{ key: string; value: string }>('set_setting')
    expect(args.key).toBe(SESSION_STATE_SETTING_KEY)
    expect(JSON.parse(args.value)).toEqual(state)
  })
})

describe('loadSessionState', () => {
  it('returns null when no state is stored', async () => {
    getSettingReturn = null
    const result = await loadSessionState()
    expect(result).toBeNull()
  })

  it('returns null when stored value is "null" string', async () => {
    getSettingReturn = 'null'
    const result = await loadSessionState()
    expect(result).toBeNull()
  })

  it('returns parsed state when valid JSON is stored', async () => {
    const state: SessionState = {
      version: 1,
      connections: [
        {
          profileId: 'p1',
          activeTabIndex: 1,
          tabs: [
            {
              type: 'table-data',
              tabId: 't1',
              databaseName: 'db1',
              tableName: 'users',
              parentQueryTabId: 'q1',
              objectType: 'view',
            },
            { type: 'query-editor', tabId: 't2', sql: 'SELECT 1' },
          ],
        },
      ],
    }
    getSettingReturn = JSON.stringify(state)

    const result = await loadSessionState()
    expect(result).toEqual(state)
  })

  it('returns null for invalid JSON', async () => {
    const warnSpy = silenceConsole('warn')
    getSettingReturn = 'not-json{{'
    const result = await loadSessionState()
    expect(result).toBeNull()
    expect(warnSpy).not.toHaveBeenCalled()
  })

  it('returns null for wrong version', async () => {
    silenceConsole('warn')
    getSettingReturn = JSON.stringify({ version: UNSUPPORTED_SESSION_VERSION, connections: [] })
    const result = await loadSessionState()
    expect(result).toBeNull()
  })

  it('returns null when connections field is missing', async () => {
    silenceConsole('warn')
    getSettingReturn = JSON.stringify({ version: 1 })
    const result = await loadSessionState()
    expect(result).toBeNull()
  })
})
