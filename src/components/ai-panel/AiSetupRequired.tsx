import { joinClassNames } from '../../lib/class-names'
import { ASSISTANT_QUIET, ASSISTANT_STRONG } from '../../lib/class-names-assistant'
import { useSettingsStore } from '../../stores/settings-store'
import { Button } from '../common/Button'

export function AiSetupRequired() {
  return (
    <div
      className="flex flex-1 flex-col items-start gap-3 px-4 pt-2"
      data-testid="ai-setup-required"
    >
      <h3
        className={joinClassNames(['font-headline text-subtitle font-semibold', ASSISTANT_STRONG])}
      >
        Choose a chat model
      </h3>
      <p className={joinClassNames(['text-body', ASSISTANT_QUIET])}>
        The assistant needs an OpenAI-compatible endpoint and a chat model with native tool calling.
        Embeddings are optional.
      </p>
      <Button
        variant="accent"
        onClick={() => useSettingsStore.getState().openDialog('ai')}
        data-testid="ai-setup-open-settings"
      >
        Open AI settings
      </Button>
    </div>
  )
}
