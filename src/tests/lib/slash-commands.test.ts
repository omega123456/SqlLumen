import { describe, it, expect, beforeEach } from 'vitest'
import { ipc, expectToast } from '../ipc-mock'
import { requireDefined } from '../helpers/assertion-utils'
import { resetSettingsStore, settingsWith } from '../helpers/settings-test-utils'
import {
  SLASH_COMMANDS,
  listCommands,
  slashMenuItems,
  parseSkillInvocation,
  findCommand,
  executeRemember,
  resolveRememberScope,
  parseSlashInvocation,
  isEmptyRememberInvocation,
  shouldAskForRememberScope,
} from '../../lib/slash-commands'

import {
  COMMERCE_MENU_SKILLS,
  COMMERCE_SKILLS,
  REMEMBER_MENU_ITEM,
} from '../helpers/ai-instructions-fixtures'

const SESSION_ID = 'session-1'
const REMEMBER_SCOPE_SETTING = 'ai.rememberScope'

function setRememberScope(value: string): void {
  resetSettingsStore(settingsWith({ [REMEMBER_SCOPE_SETTING]: value }))
}

function requireRememberCommand() {
  return requireDefined(findCommand('remember'), 'remember command')
}

describe('slash-commands', () => {
  beforeEach(() => {
    setRememberScope('connection')
  })

  it('registry contains /remember', () => {
    const names = SLASH_COMMANDS.map((command) => command.name)
    expect(names).toContain('remember')
  })

  it('listCommands returns all registered commands', () => {
    expect(listCommands()).toEqual(SLASH_COMMANDS)
    expect(listCommands().map((command) => command.name)).toContain('remember')
  })

  it('lists built-in commands first and only the skills the user can run', () => {
    expect(slashMenuItems(COMMERCE_SKILLS.skills)).toEqual([
      REMEMBER_MENU_ITEM,
      ...COMMERCE_MENU_SKILLS,
    ])
  })

  it('parses a typed skill invocation only for listed skills', () => {
    const items = slashMenuItems(COMMERCE_SKILLS.skills)
    expect(parseSkillInvocation('/check-naming  orders ', items)).toEqual({
      name: 'check-naming',
      question: 'orders',
    })
    expect(parseSkillInvocation('/remember orders', items)).toBeNull()
    expect(parseSkillInvocation('/pii-scan', items)).toBeNull()
    expect(parseSkillInvocation('check-naming', items)).toBeNull()
  })

  it('findCommand("remember") returns the command', () => {
    const cmd = requireRememberCommand()
    expect(cmd.name).toBe('remember')
    expect(cmd.description).toBeTruthy()
  })

  it('findCommand("unknown") returns undefined', () => {
    expect(findCommand('unknown')).toBeUndefined()
  })

  it('executes /remember with trimmed args and shows success toast', async () => {
    const remember = requireRememberCommand()

    await remember.execute('  save this note  ', SESSION_ID)

    expect(ipc.payloads('save_memory')).toEqual([
      expect.objectContaining({
        sessionId: SESSION_ID,
        content: 'save this note',
      }),
    ])
    await expectToast('success', 'Memory saved')
  })

  it('rejects /remember with empty args and shows an error toast', async () => {
    const remember = requireRememberCommand()

    await expect(remember.execute('   ', SESSION_ID)).rejects.toThrow(
      'Cannot save empty memory. Usage: /remember <text>'
    )

    await expectToast('error', 'Please provide text to remember')
    expect(ipc.payloads('save_memory')).toEqual([])
  })

  it('logs and rethrows when /remember fails to save', async () => {
    const remember = requireRememberCommand()
    ipc.override('save_memory', () => {
      throw new Error('backend unavailable')
    })

    await expect(remember.execute('remember me', SESSION_ID)).rejects.toThrow('backend unavailable')

    const logCalls = ipc.payloads<{ level: string; message: string }>('log_frontend')
    const matched = logCalls.some(
      (entry) =>
        entry.level === 'error' &&
        typeof entry.message === 'string' &&
        entry.message.includes('[slash-commands] /remember failed: backend unavailable')
    )
    expect(matched).toBe(true)

    await expectToast('error', 'Failed to save memory')
  })

  describe('scope resolution', () => {
    it('resolveRememberScope reads the setting value', () => {
      setRememberScope('global')
      expect(resolveRememberScope()).toBe('global')
    })

    it('resolveRememberScope falls back to connection for unknown values', () => {
      setRememberScope('bogus')
      expect(resolveRememberScope()).toBe('connection')
    })

    it('executeRemember saves at the default scope and returns a saved result', async () => {
      setRememberScope('global')
      const result = await executeRemember('a global note', SESSION_ID)
      expect(result.type).toBe('saved')
      expect(ipc.payloads('save_memory')).toEqual([
        expect.objectContaining({
          sessionId: SESSION_ID,
          content: 'a global note',
          scope: 'global',
        }),
      ])
      await expectToast('success', 'Memory saved')
    })

    it('executeRemember honors an explicit caller-provided scope over the setting', async () => {
      setRememberScope('connection')
      await executeRemember('group note', SESSION_ID, 'group')
      expect(ipc.payloads('save_memory')).toEqual([expect.objectContaining({ scope: 'group' })])
    })

    it('executeRemember returns ask without saving when scope is "ask"', async () => {
      setRememberScope('ask')
      const result = await executeRemember('  unsure note  ', SESSION_ID)
      expect(result).toEqual({ type: 'ask', content: 'unsure note' })
      expect(ipc.payloads('save_memory')).toEqual([])
    })

    it('executeRemember rejects empty input regardless of scope', async () => {
      setRememberScope('ask')
      await expect(executeRemember('   ', SESSION_ID)).rejects.toThrow(
        'Cannot save empty memory. Usage: /remember <text>'
      )
      expect(ipc.payloads('save_memory')).toEqual([])
    })
  })
})

describe('slash invocations', () => {
  beforeEach(() => {
    setRememberScope('connection')
  })

  it('parses a known command with its arguments', () => {
    const invocation = parseSlashInvocation('/remember prefer snake_case')
    expect(invocation?.command.name).toBe('remember')
    expect(invocation?.commandArgs).toBe('prefer snake_case')
  })

  it('does not parse plain text, an unknown command or multi-line text', () => {
    expect(parseSlashInvocation('show me the users')).toBeNull()
    expect(parseSlashInvocation('/unknown thing')).toBeNull()
    expect(parseSlashInvocation('/remember first\nsecond')).toBeNull()
  })

  it('detects a /remember with nothing to remember', () => {
    const empty = parseSlashInvocation('/remember   ')
    const filled = parseSlashInvocation('/remember note')
    expect(empty && isEmptyRememberInvocation(empty)).toBe(true)
    expect(filled && isEmptyRememberInvocation(filled)).toBe(false)
  })

  it('asks for a scope only when the remember scope setting says so', () => {
    const invocation = parseSlashInvocation('/remember note')
    expect(invocation && shouldAskForRememberScope(invocation)).toBe(false)
    setRememberScope('ask')
    expect(invocation && shouldAskForRememberScope(invocation)).toBe(true)
  })
})
