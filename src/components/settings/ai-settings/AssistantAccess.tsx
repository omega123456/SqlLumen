import {
  Brain,
  Database,
  HourglassMedium,
  Info,
  ListNumbers,
  SlidersHorizontal,
  Timer,
} from '@phosphor-icons/react'
import {
  ACCESS_MODES,
  ACCESS_MODE_TEXT,
  ALLOW_SELECT_SETTING_KEY,
  REQUIRE_APPROVAL_SETTING_KEY,
  type AccessMode,
} from '../../../stores/ai-store/access'
import {
  REASONING_BUDGET_SETTING_KEY,
  REASONING_LEVEL_OPTIONS,
  REASONING_LEVEL_SETTING_KEY,
  resolveReasoningLevel,
} from '../../../stores/ai-store/reasoning'
import {
  AI_MAX_READ_TIMEOUT_MAX,
  AI_MAX_READ_TIMEOUT_MIN,
  AI_MAX_READ_TIMEOUT_SETTING,
  AI_READ_TIMEOUT_MAX,
  AI_READ_TIMEOUT_MIN,
  AI_READ_TIMEOUT_SETTING,
  AI_REASONING_BUDGET_MAX,
  AI_REASONING_BUDGET_MIN,
  AI_STEPS_MAX,
  AI_STEPS_MIN,
  AI_STEPS_SETTING,
  useSettingsStore,
  useSettingValue,
} from '../../../stores/settings-store'
import { Dropdown } from '../../common/Dropdown'
import { DescribedOption } from '../../common/dropdown/DescribedOption'
import { ACCESS_MODE_OPTION_ICON_SIZE, AccessModeIcon } from '../../shared/AccessModeIcon'
import { SettingsExpander } from '../SettingsExpander'
import { SettingsRow } from '../SettingsRow'
import { NumericSetting } from './AiSettingControls'
import { setPendingSetting } from './ai-settings-model'

const READS_DISABLED_HELP = 'Needs database reads allowed.'
const ACCESS_OPTIONS = ACCESS_MODES.map((mode) => ({
  value: mode,
  label: ACCESS_MODE_TEXT[mode].title,
  description: ACCESS_MODE_TEXT[mode].description,
}))
const OPTIONS_WIDTH = 360

function useAccessMode(): AccessMode {
  const allowed = useSettingValue(ALLOW_SELECT_SETTING_KEY) === 'true'
  const ask = useSettingValue(REQUIRE_APPROVAL_SETTING_KEY) === 'true'
  if (!allowed) return 'off'
  return ask ? 'ask' : 'auto'
}

function changeAccess(mode: AccessMode) {
  const readsDisabled = mode === 'off'
  if (readsDisabled) {
    const { discardInvalidPendingChange } = useSettingsStore.getState()
    discardInvalidPendingChange(AI_READ_TIMEOUT_SETTING)
    discardInvalidPendingChange(AI_MAX_READ_TIMEOUT_SETTING)
  }
  setPendingSetting(ALLOW_SELECT_SETTING_KEY, String(!readsDisabled))
  setPendingSetting(REQUIRE_APPROVAL_SETTING_KEY, String(mode !== 'auto'))
}

function ReasoningSettings() {
  const level = resolveReasoningLevel(useSettingValue(REASONING_LEVEL_SETTING_KEY))
  const budget = useSettingValue(REASONING_BUDGET_SETTING_KEY)
  const error = useSettingsStore((state) => state.validationErrors[REASONING_BUDGET_SETTING_KEY])
  return (
    <>
      <SettingsRow
        icon={Brain}
        title="Reasoning"
        description="How long the model thinks before answering. Some models ignore it."
      >
        <div className="w-50 max-w-full">
          <Dropdown
            id="settings-ai-reasoning-level"
            data-testid="settings-ai-reasoning-level"
            ariaLabel="Reasoning"
            options={REASONING_LEVEL_OPTIONS}
            value={level}
            minPanelWidth={OPTIONS_WIDTH}
            panelAlign="end"
            optionChrome="check"
            renderOptionLabel={(option) => (
              <DescribedOption label={option.label} description={option.description} />
            )}
            onChange={(value) => setPendingSetting(REASONING_LEVEL_SETTING_KEY, value)}
          />
        </div>
      </SettingsRow>
      <SettingsExpander
        icon={SlidersHorizontal}
        title="Advanced"
        summary={budget ? `${budget} tokens` : 'Defaults'}
        invalid={Boolean(error)}
      >
        <NumericSetting
          settingKey={REASONING_BUDGET_SETTING_KEY}
          id="settings-ai-reasoning-budget"
          title="Thinking budget"
          description="Token cap for thinking. Blank uses each level’s default."
          min={AI_REASONING_BUDGET_MIN}
          max={AI_REASONING_BUDGET_MAX}
          placeholder="Level default"
        />
      </SettingsExpander>
    </>
  )
}

function DatabaseAccessRow({ mode }: { mode: AccessMode }) {
  return (
    <SettingsRow
      icon={Database}
      title="Database access"
      description="What the assistant may run against your database."
    >
      <div className="w-50 max-w-full">
        <Dropdown
          id="settings-ai-access"
          data-testid="settings-ai-access"
          ariaLabel="Database access"
          options={ACCESS_OPTIONS}
          value={mode}
          minPanelWidth={OPTIONS_WIDTH}
          panelAlign="end"
          optionChrome="check"
          renderOptionLabel={(option) => (
            <DescribedOption
              label={option.label}
              description={option.description}
              icon={
                <AccessModeIcon
                  mode={option.value}
                  size={ACCESS_MODE_OPTION_ICON_SIZE}
                  weight="regular"
                />
              }
            />
          )}
          onChange={changeAccess}
        />
      </div>
    </SettingsRow>
  )
}

export function AssistantAccess() {
  const mode = useAccessMode()
  const disabled = mode === 'off'
  const timeoutHelp = disabled
    ? READS_DISABLED_HELP
    : 'Stop a read after this many minutes. 1 to 10.'
  const maxTimeoutHelp = disabled
    ? READS_DISABLED_HELP
    : 'After a timeout, the assistant can ask to run the read once more for this long. Set it to the read timeout to turn this off. 1 to 30.'
  return (
    <section aria-label="Assistant access">
      <h3 className="mt-5 mb-2 text-body font-semibold">Defaults for new chats</h3>
      <div className="flex flex-col gap-0.5">
        <DatabaseAccessRow mode={mode} />
        <NumericSetting
          icon={Timer}
          settingKey={AI_READ_TIMEOUT_SETTING}
          title="Read timeout (minutes)"
          description={timeoutHelp}
          id="settings-ai-read-timeout"
          disabled={disabled}
          min={AI_READ_TIMEOUT_MIN}
          max={AI_READ_TIMEOUT_MAX}
        />
        <NumericSetting
          icon={HourglassMedium}
          settingKey={AI_MAX_READ_TIMEOUT_SETTING}
          title="Longest read you can approve (minutes)"
          description={maxTimeoutHelp}
          id="settings-ai-max-read-timeout"
          disabled={disabled}
          min={AI_MAX_READ_TIMEOUT_MIN}
          max={AI_MAX_READ_TIMEOUT_MAX}
        />
        <NumericSetting
          icon={ListNumbers}
          settingKey={AI_STEPS_SETTING}
          title="Steps per answer"
          description="Each step is one round of tool calls. 5 to 100."
          id="settings-ai-steps-per-answer"
          min={AI_STEPS_MIN}
          max={AI_STEPS_MAX}
        />
        <ReasoningSettings />
      </div>
      <p className="mt-3 flex items-center gap-2 text-caption text-light-on-surface-variant dark:text-dark-on-surface-variant">
        <Info size={14} aria-hidden />
        Each chat can change access and reasoning from its composer.
      </p>
    </section>
  )
}
