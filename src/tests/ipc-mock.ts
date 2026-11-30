import { afterEach, beforeEach, expect } from 'vitest'
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks'
import { emit } from '@tauri-apps/api/event'
import type { InvokeArgs } from '@tauri-apps/api/core'

import { IPC_FIXTURES, type IpcHandler } from './fixtures'

const _overrides = new Map<string, IpcHandler>()
const _calls = new Map<string, unknown[]>()

function payloadOfCall(call: unknown): unknown {
  return (call as { payload?: unknown } | undefined)?.payload
}

export type IpcPayloadHandler<TPayload = Record<string, unknown>> = (
  payload: TPayload,
  commandName?: string
) => unknown

export function onPayload<TPayload = Record<string, unknown>>(
  handler: IpcPayloadHandler<TPayload>
): IpcHandler {
  return (args, commandName) => handler(payloadOfArgs(args) as TPayload, commandName)
}

export function payloadOfArgs(args: Record<string, unknown> | undefined): Record<string, unknown> {
  return (args?.payload ?? {}) as Record<string, unknown>
}

export const ipc = {
  override(commandName: string, handlerFn: IpcHandler): void {
    if (commandName === '*') {
      throw new Error('[ipc-mock] Wildcard override not allowed — use specific command names')
    }
    _overrides.set(commandName, handlerFn)
  },

  overrideArgs<TArgs = Record<string, unknown>>(
    commandName: string,
    handlerFn: (args: TArgs, commandName?: string) => unknown
  ): void {
    ipc.override(commandName, (args, name) => handlerFn((args ?? {}) as TArgs, name))
  },

  overridePayload<TPayload = Record<string, unknown>>(
    commandName: string,
    handlerFn: IpcPayloadHandler<TPayload>
  ): void {
    ipc.override(commandName, onPayload(handlerFn))
  },

  calls<TArgs = unknown>(commandName: string): TArgs[] {
    return (_calls.get(commandName) ?? []) as TArgs[]
  },

  payloads<TPayload = unknown>(commandName: string): TPayload[] {
    return ipc.calls(commandName).map(payloadOfCall) as TPayload[]
  },

  payloadOf<TPayload = unknown>(commandName: string, index = 0): TPayload | undefined {
    const allPayloads = ipc.payloads<TPayload>(commandName)
    return allPayloads[index]
  },

  requirePayload<TPayload = Record<string, unknown>>(commandName: string, index = 0): TPayload {
    const payload = ipc.payloadOf<TPayload>(commandName, index)
    if (payload === undefined) {
      throw new Error(`Expected IPC payload #${index} for "${commandName}"`)
    }
    return payload
  },

  lastPayload<TPayload = unknown>(commandName: string): TPayload | undefined {
    const allPayloads = ipc.payloads<TPayload>(commandName)
    return allPayloads[allPayloads.length - 1]
  },

  emit<TPayload = unknown>(eventName: string, payload?: TPayload): Promise<void> {
    return emit(eventName, payload)
  },

  reset(): void {
    _overrides.clear()
    _calls.clear()
  },
} as const

export async function expectToast(
  type: 'success' | 'error' | 'warning',
  messageSubstring: string
): Promise<void> {
  // Dynamic import prevents eager loading of toast-store before test-level vi.mock calls run.
  const { useToastStore } = await import('../stores/toast-store')
  const toasts = useToastStore.getState().toasts
  const matched = toasts.some(
    (toast) =>
      toast.variant === type &&
      (toast.title.includes(messageSubstring) ||
        (toast.message?.includes(messageSubstring) ?? false))
  )
  expect(matched).toBe(true)
}

interface FrontendLogMatch {
  level: string
  messageFragment: string
}

function isMatchingFrontendLog(payload: Record<string, unknown>, match: FrontendLogMatch): boolean {
  const message = String(payload.message ?? '')
  return payload.level === match.level && message.includes(match.messageFragment)
}

export function hasFrontendLog(match: FrontendLogMatch): boolean {
  return ipc
    .payloads<Record<string, unknown>>('log_frontend')
    .some((payload) => isMatchingFrontendLog(payload, match))
}

export function overrideIpcCommands(overrides: Record<string, IpcHandler>): void {
  Object.entries(overrides).forEach(([commandName, handler]) => ipc.override(commandName, handler))
}

export function overrideNamedIpcCommands(
  commandNames: readonly string[],
  handler: (commandName: string, args?: Record<string, unknown>) => unknown
): void {
  commandNames.forEach((commandName) =>
    ipc.override(commandName, (args) => handler(commandName, requestOfArgs(args)))
  )
}

export function overrideCommandsWithNullDefaults<TCommand extends string>(
  commandNames: readonly TCommand[],
  handlers: Partial<Record<TCommand, IpcHandler>>
): void {
  commandNames.forEach((commandName) =>
    ipc.override(commandName, handlers[commandName] ?? (() => null))
  )
}

export function requestOfArgs(
  args: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  if (!args) return undefined
  if ('payload' in args) return payloadOfArgs(args)
  return args
}

function isJsonArgs(payload: InvokeArgs | undefined): payload is Record<string, unknown> {
  if (payload === null) return false
  if (typeof payload !== 'object') return false
  if (Array.isArray(payload)) return false
  if (payload instanceof ArrayBuffer) return false
  return !(payload instanceof Uint8Array)
}

function recordCommandCall(commandName: string, args: Record<string, unknown> | undefined): void {
  const recordedCalls = _calls.get(commandName) ?? []
  const snapshot = args !== undefined ? JSON.parse(JSON.stringify(args)) : undefined
  recordedCalls.push(snapshot)
  _calls.set(commandName, recordedCalls)
}

function resolveCommandResponse(
  commandName: string,
  args: Record<string, unknown> | undefined
): unknown {
  const override = _overrides.get(commandName)
  if (override) return override(args, commandName)

  const fixture = IPC_FIXTURES[commandName]
  if (fixture) return fixture(args, commandName)

  throw new Error(`[vitest] Unmocked Tauri IPC command: ${commandName}`)
}

interface ModuleCacheCleanup {
  load: () => Promise<Record<string, unknown>>
  clearMethodName: string
}

// Dynamic imports avoid defeating vi.mock() in tests that mock these modules.
const MODULE_CACHE_CLEANUPS: readonly ModuleCacheCleanup[] = [
  {
    load: () => import('../components/query-editor/schema-metadata-cache'),
    clearMethodName: '_clearAllCaches',
  },
  {
    load: () => import('../components/query-editor/routine-parameter-cache'),
    clearMethodName: '_clearAllRoutineCaches',
  },
  {
    load: () => import('../lib/schema-cache-bootstrap'),
    clearMethodName: '_clearPendingBootstraps',
  },
]

function invokeCacheClear(moduleNamespace: Record<string, unknown>, clearMethodName: string): void {
  const clearFn = moduleNamespace[clearMethodName]
  if (typeof clearFn !== 'function') return
  try {
    clearFn()
  } catch {
    // Partially mocked module controls its own cleanup.
  }
}

async function clearModuleCaches(): Promise<void> {
  const settledModules = await Promise.allSettled(
    MODULE_CACHE_CLEANUPS.map((entry) => entry.load())
  )
  settledModules.forEach((outcome, index) => {
    if (outcome.status !== 'fulfilled') return
    invokeCacheClear(outcome.value, MODULE_CACHE_CLEANUPS[index].clearMethodName)
  })
}

export function setupIpc(): void {
  beforeEach(() => {
    mockIPC(
      (commandName: string, payload?: InvokeArgs) => {
        const args = isJsonArgs(payload) ? payload : undefined
        recordCommandCall(commandName, args)
        return resolveCommandResponse(commandName, args)
      },
      { shouldMockEvents: true }
    )
  })

  afterEach(async () => {
    ipc.reset()
    await clearModuleCaches()
    clearMocks()
  })
}
