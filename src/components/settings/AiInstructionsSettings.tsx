import { InfoIcon } from '@phosphor-icons/react'
import { editInstructions, revertInstructions } from '../../stores/ai-instructions-store'
import { ComposedPreview } from './ai-instructions/ComposedPreview'
import { ConnectionScopePicker } from './ai-instructions/ConnectionScopePicker'
import { InstructionCard } from './ai-instructions/InstructionCard'
import { useInstructionDrafts } from './ai-instructions/use-instruction-drafts'
import { useScopePage } from './ai-instructions/use-scope-page'

const PICKER_TITLE = 'Show instructions for'

export function AiInstructionsSettings() {
  const page = useScopePage()
  const drafts = useInstructionDrafts(page.selected?.id ?? null)
  return (
    <div
      data-testid="ai-instructions-settings"
      className="text-light-on-surface dark:text-dark-on-surface"
    >
      <p className="mb-4 text-body text-light-on-surface-variant dark:text-dark-on-surface-variant">
        Standing guidance added to the assistant’s system prompt. Instructions are always included;
        memories are only searched when relevant.
      </p>
      <ConnectionScopePicker
        id="settings-ai-instructions-connection"
        title={PICKER_TITLE}
        description="Global, the connection’s group, and the connection itself all apply."
        connections={page.savedConnections}
        groups={page.connectionGroups}
        value={page.selected?.id ?? null}
        onChange={page.select}
      />
      <h3 className="mt-5 mb-2 text-body font-semibold">Instructions</h3>
      <div className="flex flex-col gap-0.5">
        {page.targets.map((target) => (
          <InstructionCard
            key={`${target.scope}-${target.ownerId ?? ''}`}
            target={target}
            value={drafts.draftFor(target)}
            dirty={drafts.isDirty(target)}
            onChange={(text) => editInstructions(target, text)}
            onSave={() => void drafts.save(target)}
            onRevert={() => revertInstructions(target)}
          />
        ))}
      </div>
      {page.selected && drafts.preview && (
        <div className="mt-3">
          <ComposedPreview preview={drafts.preview} connectionName={page.selected.name} />
        </div>
      )}
      <p className="mt-3 flex items-center gap-2 text-caption text-light-on-surface-variant dark:text-dark-on-surface-variant">
        <InfoIcon size={14} aria-hidden /> Saved changes apply from the next message, in every chat.
      </p>
    </div>
  )
}
