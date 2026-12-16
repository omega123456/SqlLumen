import { memo, useState } from 'react'
import { BookmarkSimpleIcon, CaretDownIcon, CaretRightIcon } from '@phosphor-icons/react'
import type { RecalledMemory } from '../../lib/ai-commands'
import { MEMORY_TYPE_LABELS } from '../../lib/ai-memory-commands'
import { SCOPE_ICONS } from '../../lib/assistant-scope-display'
import { joinClassNames } from '../../lib/class-names'
import {
  ACTIVITY_ROW_INDENT,
  ASSISTANT_ACCENT_ICON,
  ASSISTANT_META,
} from '../../lib/class-names-assistant'
import { FOCUS_RING } from '../../lib/focus-ring'
import { Button } from '../common/Button'

const ROW_ICON_SIZE = 14
const SMALL_ICON_SIZE = 12

function recalledLabel(count: number): string {
  return count === 1 ? 'Recalled 1 saved memory' : `Recalled ${count} saved memories`
}

function RecalledMemoryRow({ memory }: { memory: RecalledMemory }) {
  const ScopeGlyph = SCOPE_ICONS[memory.scope]
  const showBody = memory.content.trim() !== memory.summary.trim()
  return (
    <div
      className="flex flex-col gap-0.5 border-t border-light-stroke-divider pt-1.5 first:border-t-0 first:pt-0 dark:border-dark-stroke-divider"
      data-testid={`ai-recalled-memory-${memory.id}`}
    >
      <div className="flex flex-wrap items-center gap-1.5 text-meta">
        <ScopeGlyph size={SMALL_ICON_SIZE} aria-hidden className="shrink-0" />
        <span className="font-semibold text-light-on-surface dark:text-dark-on-surface">
          {memory.summary}
        </span>
        <span className="text-size-caption text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {MEMORY_TYPE_LABELS[memory.memoryType]} · #{memory.id}
        </span>
      </div>
      {showBody && (
        <p className="text-meta whitespace-pre-wrap text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {memory.content}
        </p>
      )}
    </div>
  )
}

export const RecalledMemoriesEvidence = memo(function RecalledMemoriesEvidence({
  memories,
}: {
  memories: RecalledMemory[]
}) {
  const [open, setOpen] = useState(false)
  const Caret = open ? CaretDownIcon : CaretRightIcon
  return (
    <div className="flex flex-col gap-1.5" data-testid="ai-recalled-memories">
      <div className={ASSISTANT_META}>
        <BookmarkSimpleIcon size={ROW_ICON_SIZE} className={ASSISTANT_ACCENT_ICON} aria-hidden />
        <span className="min-w-0">{recalledLabel(memories.length)}</span>
        <Button
          variant="bare"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          data-testid="ai-recalled-memories-toggle"
          className={joinClassNames([
            'ml-auto inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-control px-1 py-0.5 text-meta font-semibold text-light-primary hover:bg-light-fill-subtle-hover dark:text-dark-primary dark:hover:bg-dark-fill-subtle-hover',
            FOCUS_RING,
          ])}
        >
          <Caret size={SMALL_ICON_SIZE} aria-hidden />
          {open ? 'Hide' : 'Show'}
        </Button>
      </div>
      {open && (
        <div
          data-testid="ai-recalled-memories-list"
          className={joinClassNames([
            'flex flex-col gap-2 rounded-card bg-light-surface-container-lowest px-3 py-2 dark:bg-dark-surface-container-lowest',
            ACTIVITY_ROW_INDENT,
          ])}
        >
          {memories.map((memory) => (
            <RecalledMemoryRow key={memory.id} memory={memory} />
          ))}
        </div>
      )}
    </div>
  )
})
