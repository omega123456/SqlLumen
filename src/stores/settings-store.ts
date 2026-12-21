import { create } from 'zustand'
import { getAllSettings, setSetting } from '../lib/tauri-commands'
import { DEFAULT_UPDATE_INTERVAL } from '../lib/update-intervals'
import type { SettingsSection } from '../types/schema'

import { logFrontendError } from '../lib/app-log-commands'
import {
  ACCESS_SETTING_KEYS,
  ALLOW_SELECT_SETTING_KEY,
  applyAccessDefaults,
  defaultsFromSettings,
} from './ai-store/access'

export const AI_READ_TIMEOUT_SETTING = 'ai.assistant.readTimeoutMinutes'
export const AI_MAX_READ_TIMEOUT_SETTING = 'ai.assistant.maxReadTimeoutMinutes'
const AI_READ_LIMIT_SETTINGS = [AI_READ_TIMEOUT_SETTING, AI_MAX_READ_TIMEOUT_SETTING]

export const AI_STEPS_SETTING = 'ai.assistant.stepsPerAnswer'
export const AI_STEPS_DEFAULT = '25'

export const SETTINGS_DEFAULTS: Record<string, string> = {
  theme: 'system',
  'log.level': 'info',
  'session.restore': 'true',
  'editor.fontFamily': 'JetBrains Mono',
  'editor.fontSize': '14',
  'editor.lineHeight': '1.6',
  'editor.wordWrap': 'false',
  'editor.minimap': 'false',
  'editor.lineNumbers': 'true',
  'editor.autocompleteBackticks': 'false',
  'results.pageSize': '500',
  'results.maxRows': '100000',
  'results.nullDisplay': 'NULL',
  'results.cacheTTL': '1800',
  'results.tableTabsInBottomPanel': 'false',
  'results.maxTabsPerGroup': '0',
  'connection.defaultTimeout': '10',
  'appearance.zoom': '100',
  'connection.defaultKeepalive': '60',
  'updates.checkInterval': DEFAULT_UPDATE_INTERVAL,
  shortcuts: '{}',
  'commandPalette.recents': '{}',
  'session.state': 'null',
  'snapshots.frequency': 'daily',
  'snapshots.keep': '10',
  'ai.enabled': 'false',
  'ai.endpoint': '',
  'ai.embeddingEndpoint': '',
  'ai.model': '',
  'ai.embeddingModel': '',
  'ai.temperature': '0.3',
  'ai.reasoningLevel': 'medium',
  'ai.reasoningBudgetTokens': '',
  'ai.contextWindow': '32768',
  [ALLOW_SELECT_SETTING_KEY]: 'false',
  'ai.assistant.requireApproval': 'true',
  [AI_READ_TIMEOUT_SETTING]: '1',
  [AI_MAX_READ_TIMEOUT_SETTING]: '5',
  [AI_STEPS_SETTING]: AI_STEPS_DEFAULT,
  'ai.rememberScope': 'connection',
}

const GENERAL_SETTING_KEYS = new Set([
  'theme',
  'session.restore',
  'session.state',
  'snapshots.frequency',
  'snapshots.keep',
])

const AI_CONNECTION_KEYS = new Set([
  'ai.endpoint',
  'ai.embeddingEndpoint',
  'ai.model',
  'ai.embeddingModel',
  'ai.temperature',
  'ai.contextWindow',
])

const SECTION_BY_KEY_PREFIX: Record<string, SettingsSection> = {
  'connection.': 'general',
  'appearance.': 'general',
  'editor.': 'editor',
  'results.': 'results',
  'log.': 'logging',
  'ai.': 'ai',
  'updates.': 'updates',
}

function sectionForKey(key: string): SettingsSection | null {
  if (AI_CONNECTION_KEYS.has(key)) return 'ai-connection'
  if (key === 'ai.rememberScope') return null
  if (GENERAL_SETTING_KEYS.has(key)) return 'general'
  if (key === 'shortcuts') return 'shortcuts'
  const prefix = Object.keys(SECTION_BY_KEY_PREFIX).find((candidate) => key.startsWith(candidate))
  return prefix ? SECTION_BY_KEY_PREFIX[prefix] : null
}

export const RESULTS_MAX_ROWS_MIN = 1_000

export const RESULTS_MAX_ROWS_MAX = 1_000_000

export const RESULTS_MAX_ROWS_ERROR = 'Enter a whole number from 1,000 to 1,000,000.'

export const AI_REASONING_BUDGET_MIN = 1_024

export const AI_REASONING_BUDGET_MAX = 131_072

export const AI_REASONING_BUDGET_ERROR =
  'Enter a whole number from 1,024 to 131,072, or leave blank for the level default.'

export const AI_READ_TIMEOUT_MIN = 1
export const AI_READ_TIMEOUT_MAX = 10
export const AI_READ_TIMEOUT_ERROR = 'Enter a whole number from 1 to 10.'

export const AI_MAX_READ_TIMEOUT_MIN = 1
export const AI_MAX_READ_TIMEOUT_MAX = 30
export const AI_MAX_READ_TIMEOUT_ERROR = 'Enter a whole number from 1 to 30.'

export const AI_STEPS_MIN = 5

export const AI_STEPS_MAX = 100

export const AI_STEPS_ERROR = 'Enter a whole number from 5 to 100.'

type ReadEffectiveSetting = (key: string) => string

type SettingValidator = (value: string, read: ReadEffectiveSetting) => string | null

function isWholeNumberInRange(value: string, minimum: number, maximum: number): boolean {
  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed)) return false
  const number = Number(trimmed)
  return number >= minimum && number <= maximum
}

function readTimeoutError(value: string): string | null {
  const valid = isWholeNumberInRange(value, AI_READ_TIMEOUT_MIN, AI_READ_TIMEOUT_MAX)
  return valid ? null : AI_READ_TIMEOUT_ERROR
}

function maxReadTimeoutError(value: string, read: ReadEffectiveSetting): string | null {
  const valid = isWholeNumberInRange(value, AI_MAX_READ_TIMEOUT_MIN, AI_MAX_READ_TIMEOUT_MAX)
  if (!valid) return AI_MAX_READ_TIMEOUT_ERROR
  const timeout = read(AI_READ_TIMEOUT_SETTING)
  if (readTimeoutError(timeout)) return null
  const timeoutMinutes = Number(timeout)
  const capCoversTimeout = Number(value) >= timeoutMinutes
  if (capCoversTimeout) return null
  return `Must be at least the read timeout (${timeoutMinutes} min).`
}

export const SETTINGS_VALIDATORS: Record<string, SettingValidator> = {
  'results.maxRows': (value) => {
    const trimmed = value.trim()
    if (!/^\d+$/.test(trimmed)) return RESULTS_MAX_ROWS_ERROR
    const parsed = Number(trimmed)
    const isWithinRange = parsed >= RESULTS_MAX_ROWS_MIN && parsed <= RESULTS_MAX_ROWS_MAX
    return isWithinRange ? null : RESULTS_MAX_ROWS_ERROR
  },
  'ai.reasoningBudgetTokens': (value) => {
    const trimmed = value.trim()
    if (trimmed === '') return null
    if (!/^\d+$/.test(trimmed)) return AI_REASONING_BUDGET_ERROR
    const parsed = Number(trimmed)
    const isWithinRange = parsed >= AI_REASONING_BUDGET_MIN && parsed <= AI_REASONING_BUDGET_MAX
    return isWithinRange ? null : AI_REASONING_BUDGET_ERROR
  },
  [AI_STEPS_SETTING]: (value) => {
    const trimmed = value.trim()
    if (!/^\d+$/.test(trimmed)) return AI_STEPS_ERROR
    const parsed = Number(trimmed)
    const isWithinRange = parsed >= AI_STEPS_MIN && parsed <= AI_STEPS_MAX
    return isWithinRange ? null : AI_STEPS_ERROR
  },
  [AI_READ_TIMEOUT_SETTING]: readTimeoutError,
  [AI_MAX_READ_TIMEOUT_SETTING]: maxReadTimeoutError,
}

const VALIDATION_DEPENDENTS: Partial<Record<string, string[]>> = {
  [ALLOW_SELECT_SETTING_KEY]: AI_READ_LIMIT_SETTINGS,
  [AI_READ_TIMEOUT_SETTING]: [AI_MAX_READ_TIMEOUT_SETTING],
}

function validationDependents(key: string): string[] {
  return VALIDATION_DEPENDENTS[key] ?? []
}

function isKeyInSection(settingKey: string, section: SettingsSection): boolean {
  return sectionForKey(settingKey) === section
}

function keysForSection(section: SettingsSection): string[] {
  return Object.keys(SETTINGS_DEFAULTS).filter((settingKey) => isKeyInSection(settingKey, section))
}

interface SettingsState {
  settings: Record<string, string>
  pendingChanges: Record<string, string>
  validationErrors: Record<string, string>
  isLoading: boolean
  isDirty: boolean
  activeSection: SettingsSection

  isDialogOpen: boolean
  dialogSection: string | undefined

  loadSettings: () => Promise<void>
  setPendingChange: (key: string, value: string) => void
  discardInvalidPendingChange: (key: string) => void
  validateSetting: (key: string) => boolean
  save: () => Promise<void>
  discard: () => void
  resetSection: (section: SettingsSection) => void
  getSetting: (key: string) => string
  getEffectiveSetting: (key: string) => string
  setActiveSection: (section: SettingsSection) => void
  openDialog: (section?: string) => void
  closeDialog: () => void
}

async function loadSettings(): Promise<void> {
  useSettingsStore.setState({ isLoading: true })
  try {
    const loaded = await getAllSettings()
    useSettingsStore.setState({
      settings: loaded,
      pendingChanges: {},
      isDirty: false,
      isLoading: false,
    })
  } catch (error) {
    logFrontendError('[settings-store] Failed to load settings:', error)
    useSettingsStore.setState({ isLoading: false })
  }
}

function updatePendingChanges(pendingChanges: Record<string, string>): void {
  useSettingsStore.setState({
    pendingChanges: pendingChanges,
    isDirty: Object.keys(pendingChanges).length > 0,
  })
}

function setPendingChange(key: string, value: string): void {
  const state = useSettingsStore.getState()
  updatePendingChanges({ ...state.pendingChanges, [key]: value })
  validationDependents(key).forEach(validateSetting)
}

function discardInvalidPendingChange(key: string): void {
  const { pendingChanges } = useSettingsStore.getState()
  if (!(key in pendingChanges)) return
  if (validateSetting(key)) return
  const remaining = { ...pendingChanges }
  delete remaining[key]
  updatePendingChanges(remaining)
  validateSetting(key)
  validationDependents(key).forEach(validateSetting)
}

function settingValidationError(key: string): string | null {
  const validator = SETTINGS_VALIDATORS[key]
  if (!validator) return null
  const { getEffectiveSetting: read } = useSettingsStore.getState()
  const readsDisabled = read(ALLOW_SELECT_SETTING_KEY) !== 'true'
  const limitDisabled = AI_READ_LIMIT_SETTINGS.includes(key) && readsDisabled
  if (limitDisabled) return null
  return validator(read(key), read)
}

function validateSetting(key: string): boolean {
  const error = settingValidationError(key)
  const current = useSettingsStore.getState().validationErrors
  if (error === (current[key] ?? null)) return error === null
  const next = { ...current }
  delete next[key]
  if (error) next[key] = error
  useSettingsStore.setState({ validationErrors: next })
  return error === null
}

type SettingEntry = [string, string]

function isAccessSetting([key]: SettingEntry): boolean {
  return ACCESS_SETTING_KEYS.includes(key)
}

async function saveGeneralSettings(entries: SettingEntry[]): Promise<string[]> {
  const failedKeys: string[] = []
  for (const [key, value] of entries.filter((entry) => !isAccessSetting(entry))) {
    try {
      await setSetting(key, value)
    } catch (error) {
      logFrontendError(`[settings-store] Failed to save setting "${key}":`, error)
      failedKeys.push(key)
    }
  }
  return failedKeys
}

async function saveAccessSettings(entries: SettingEntry[]): Promise<string[]> {
  const accessKeys = entries.filter(isAccessSetting).map(([key]) => key)
  if (accessKeys.length === 0) return []
  try {
    await applyAccessDefaults(defaultsFromSettings(getEffectiveSetting))
    return []
  } catch (error) {
    logFrontendError('[settings-store] Failed to save assistant access defaults:', error)
    return accessKeys
  }
}

async function save(): Promise<void> {
  const pendingKeys = Object.keys(useSettingsStore.getState().pendingChanges)
  const keysToValidate = new Set(pendingKeys.flatMap((key) => [key, ...validationDependents(key)]))
  const allValid = [...keysToValidate].map(validateSetting).every(Boolean)
  const hasValidationErrors = Object.keys(useSettingsStore.getState().validationErrors).length > 0
  const canSave = allValid && !hasValidationErrors
  if (!canSave) return

  const state = useSettingsStore.getState()
  const entries = Object.entries(state.pendingChanges)
  const errors = [...(await saveGeneralSettings(entries)), ...(await saveAccessSettings(entries))]

  const failedKeys = new Set(errors)
  const remaining: Record<string, string> = {}
  for (const settingKey of errors) {
    remaining[settingKey] = state.pendingChanges[settingKey]
  }
  const updatedSettings = { ...useSettingsStore.getState().settings }
  for (const [key, value] of entries) {
    if (!failedKeys.has(key)) {
      updatedSettings[key] = value
    }
  }
  useSettingsStore.setState({
    settings: updatedSettings,
    pendingChanges: remaining,
    isDirty: Object.keys(remaining).length > 0,
  })
}

function discard(): void {
  useSettingsStore.setState({ pendingChanges: {}, isDirty: false, validationErrors: {} })
}

function resetSection(section: SettingsSection): void {
  const state = useSettingsStore.getState()
  const keys = keysForSection(section)
  const newPending = { ...state.pendingChanges }
  const newErrors = { ...state.validationErrors }
  for (const key of keys) {
    newPending[key] = SETTINGS_DEFAULTS[key]
    delete newErrors[key]
  }
  useSettingsStore.setState({
    pendingChanges: newPending,
    isDirty: Object.keys(newPending).length > 0,
    validationErrors: newErrors,
  })
}

function getSetting(key: string): string {
  const state = useSettingsStore.getState()
  if (key in state.settings) return state.settings[key]
  return SETTINGS_DEFAULTS[key] ?? ''
}

function getEffectiveSetting(key: string): string {
  const state = useSettingsStore.getState()
  if (key in state.pendingChanges) return state.pendingChanges[key]
  if (key in state.settings) return state.settings[key]
  return SETTINGS_DEFAULTS[key] ?? ''
}

function setActiveSection(section: SettingsSection): void {
  useSettingsStore.setState({ activeSection: section })
}

function openDialog(section?: string): void {
  useSettingsStore.setState({ isDialogOpen: true, dialogSection: section })
}

function closeDialog(): void {
  useSettingsStore.setState({ isDialogOpen: false, dialogSection: undefined })
}

export const useSettingsStore = create<SettingsState>()(() => ({
  settings: {},
  pendingChanges: {},
  validationErrors: {},
  isLoading: false,
  isDirty: false,
  activeSection: 'general',
  isDialogOpen: false,
  dialogSection: undefined,
  loadSettings: loadSettings,
  setPendingChange: setPendingChange,
  discardInvalidPendingChange: discardInvalidPendingChange,
  validateSetting: validateSetting,
  save: save,
  discard: discard,
  resetSection: resetSection,
  getSetting: getSetting,
  getEffectiveSetting: getEffectiveSetting,
  setActiveSection: setActiveSection,
  openDialog: openDialog,
  closeDialog: closeDialog,
}))

export function useSettingValue(key: string): string {
  return useSettingsStore((state) => {
    if (key in state.pendingChanges) return state.pendingChanges[key]
    if (key in state.settings) return state.settings[key]
    return SETTINGS_DEFAULTS[key] ?? ''
  })
}

export function useBottomTableTabsEnabled(): boolean {
  return useSettingsStore(
    (state) =>
      (state.settings['results.tableTabsInBottomPanel'] ??
        SETTINGS_DEFAULTS['results.tableTabsInBottomPanel']) === 'true'
  )
}
