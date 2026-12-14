import { TextInput } from '../../common/TextInput'
import { SettingsCaption } from '../SettingsField'
import { SettingsSection } from '../SettingsSection'
import {
  AI_READ_TIMEOUT_MAX,
  AI_READ_TIMEOUT_MIN,
  useSettingsStore,
  useSettingValue,
} from '../../../stores/settings-store'
import { isTrueSetting, setPendingSetting } from './ai-settings-model'
import { SettingSwitch } from './AiSettingControls'
import {
  ALLOW_SELECT_SETTING_KEY,
  REQUIRE_APPROVAL_SETTING_KEY,
} from '../../../stores/ai-store/access'
import { SETTINGS_MUTED_FIELD_LABEL } from '../../../lib/class-names-settings'

const READ_TIMEOUT_SETTING_KEY = 'ai.assistant.readTimeoutSeconds'

function ReadTimeoutField({ aiEnabled }: { aiEnabled: boolean }) {
  const readTimeout = useSettingValue(READ_TIMEOUT_SETTING_KEY)
  const validateSetting = useSettingsStore((state) => state.validateSetting)
  const readTimeoutError = useSettingsStore(
    (state) => state.validationErrors[READ_TIMEOUT_SETTING_KEY] ?? null
  )
  return (
    <div className="mt-2">
      <label htmlFor="settings-ai-read-timeout" className={SETTINGS_MUTED_FIELD_LABEL}>
        Read timeout (seconds)
      </label>
      <TextInput
        id="settings-ai-read-timeout"
        type="number"
        min={AI_READ_TIMEOUT_MIN}
        max={AI_READ_TIMEOUT_MAX}
        value={readTimeout}
        invalid={readTimeoutError !== null}
        aria-invalid={readTimeoutError !== null}
        aria-describedby={
          readTimeoutError !== null
            ? 'settings-ai-read-timeout-help settings-ai-read-timeout-error'
            : 'settings-ai-read-timeout-help'
        }
        onChange={(event) => setPendingSetting(READ_TIMEOUT_SETTING_KEY, event.target.value)}
        onBlur={() => validateSetting(READ_TIMEOUT_SETTING_KEY)}
        disabled={!aiEnabled}
        fieldWidth="narrow"
        data-testid="settings-ai-read-timeout"
      />
      <SettingsCaption id="settings-ai-read-timeout-help">
        Maximum seconds a read query may run before SqlLumen cancels it (5–600).
      </SettingsCaption>
      {readTimeoutError !== null && (
        <SettingsCaption
          id="settings-ai-read-timeout-error"
          tone="error"
          data-testid="settings-ai-read-timeout-error"
        >
          {readTimeoutError}
        </SettingsCaption>
      )}
    </div>
  )
}

export function AssistantAccess({ aiEnabled }: { aiEnabled: boolean }) {
  return (
    <SettingsSection
      title="Assistant access"
      description="Defaults for every chat. Each chat can inherit these or set its own value. The assistant can always inspect the schema."
    >
      <SettingSwitch
        settingKey={ALLOW_SELECT_SETTING_KEY}
        label="Allow SELECT"
        description="Let the assistant read rows with structured, read-only queries that SqlLumen builds. Writes, locks and transaction control are never allowed."
        isChecked={isTrueSetting}
        disabled={!aiEnabled}
        testId="settings-ai-allow-select"
      />
      <SettingSwitch
        settingKey={REQUIRE_APPROVAL_SETTING_KEY}
        label="Require approval"
        description="Show the exact SQL, bound values and target and wait for Approve once before each read."
        isChecked={isTrueSetting}
        disabled={!aiEnabled}
        testId="settings-ai-require-approval"
      />
      <ReadTimeoutField aiEnabled={aiEnabled} />
    </SettingsSection>
  )
}
