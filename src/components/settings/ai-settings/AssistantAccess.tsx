import { SettingsSection } from '../SettingsSection'
import { isTrueSetting } from './ai-settings-model'
import { SettingSwitch } from './AiSettingControls'
import {
  ALLOW_SELECT_SETTING_KEY,
  REQUIRE_APPROVAL_SETTING_KEY,
} from '../../../stores/ai-store/access'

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
    </SettingsSection>
  )
}
