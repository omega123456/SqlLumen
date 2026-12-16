import { Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react'
import { DotsSixVerticalIcon, PencilSimpleIcon, TrashIcon } from '@phosphor-icons/react'
import type { DragEvent } from 'react'
import { MEMORY_TYPE_LABELS, type AiMemory } from '../../../lib/ai-memory-commands'
import { joinClassNames, SCROLLBAR } from '../../../lib/class-names'
import { formatFromEpochSeconds } from '../../../lib/format-utils'
import { Button } from '../../common/Button'
import { IconButton } from '../../common/IconButton'
import { MEMORY_DRAG_MIME_TYPE, type MemoryDragPayload } from '../memory/MemoryRow'
import type { MemorySection, MemoryTreeHandlers } from './MemoryTree'

interface SavedMemoryProps {
  memory: AiMemory
  destinations: MemorySection[]
  handlers: MemoryTreeHandlers
}

function startDrag(event: DragEvent, { memory, handlers }: SavedMemoryProps) {
  const source: MemoryDragPayload = {
    memoryId: memory.id,
    fromScope: memory.scope,
    fromConnectionId: memory.connectionId,
    fromGroupId: memory.groupId,
  }
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData(MEMORY_DRAG_MIME_TYPE, JSON.stringify(source))
  event.dataTransfer.setData('text/plain', String(memory.id))
  handlers.dragState.onDragStart(source)
}

function MoveMemory({ memory, destinations, handlers }: SavedMemoryProps) {
  if (destinations.length === 0) return null
  return (
    <Menu>
      <MenuButton as={Button} variant="subtle" data-testid={`ai-memory-move-${memory.id}`}>
        Move to…
      </MenuButton>
      <MenuItems
        anchor="bottom end"
        modal={false}
        className={joinClassNames([
          'z-10040 flex max-h-72 max-w-viewport-cap flex-col overflow-y-auto rounded-overlay border border-light-stroke-flyout bg-light-surface-container-high p-1 shadow-light-flyout dark:border-dark-stroke-flyout dark:bg-dark-surface-container-high dark:shadow-dark-flyout',
          SCROLLBAR,
        ])}
      >
        {destinations.map((destination) => (
          <MenuItem key={destination.key}>
            {({ focus }) => (
              <Button
                variant={focus ? 'subtleToggled' : 'subtle'}
                contentAlign="start"
                onClick={() =>
                  void handlers.onMove({
                    memory: memory,
                    fromScope: memory.scope,
                    target: destination.owner,
                  })
                }
              >
                <destination.icon size={16} aria-hidden />
                <span className="truncate">{destination.destinationLabel}</span>
              </Button>
            )}
          </MenuItem>
        ))}
      </MenuItems>
    </Menu>
  )
}

function memoryTimestampLabel(memory: AiMemory): string {
  const wasEdited = memory.updatedAt > memory.createdAt
  const prefix = wasEdited ? 'Updated' : 'Saved'
  const epoch = wasEdited ? memory.updatedAt : memory.createdAt
  return `${prefix} ${formatFromEpochSeconds(epoch)}`
}

function SavedMemoryBody({ memory }: { memory: AiMemory }) {
  const showDetails = memory.content.trim() !== memory.summary.trim()
  return (
    <div className="min-w-0 flex-1 wrap-anywhere">
      <div className="flex flex-wrap items-center gap-1.5">
        <p className="font-semibold">{memory.summary}</p>
        <span
          className="rounded-pill bg-light-surface-container-highest px-2 py-0.5 text-size-caption text-light-on-surface-variant dark:bg-dark-surface-container-highest dark:text-dark-on-surface-variant"
          data-testid={`ai-memory-type-${memory.id}`}
        >
          {MEMORY_TYPE_LABELS[memory.memoryType]}
        </span>
        {memory.source === 'assistant' && (
          <span
            className="rounded-pill bg-light-primary-a12 px-2 py-0.5 text-size-caption font-semibold text-light-primary dark:bg-dark-primary-a12 dark:text-dark-primary"
            data-testid={`ai-memory-source-${memory.id}`}
          >
            Assistant
          </span>
        )}
      </div>
      {showDetails && (
        <p className="mt-0.5 text-size-caption whitespace-pre-wrap text-light-on-surface dark:text-dark-on-surface">
          {memory.content}
        </p>
      )}
      <p className="mt-0.5 text-caption text-light-on-surface-variant dark:text-dark-on-surface-variant">
        {memoryTimestampLabel(memory)}
      </p>
    </div>
  )
}

export function SavedMemory(props: SavedMemoryProps) {
  const { memory, handlers } = props
  return (
    <div
      className="group/row flex cursor-grab items-center gap-2 border-t border-light-stroke-divider px-4 py-3 text-body active:cursor-grabbing dark:border-dark-stroke-divider"
      data-testid={`ai-memory-item-${memory.id}`}
      draggable
      onDragStart={(event) => startDrag(event, props)}
      onDragEnd={handlers.dragState.onDragEnd}
    >
      <span
        className="flex w-7 shrink-0 justify-center opacity-0 group-hover/row:opacity-100"
        aria-hidden
        data-testid={`ai-memory-drag-${memory.id}`}
      >
        <DotsSixVerticalIcon size={16} />
      </span>
      <SavedMemoryBody memory={memory} />
      <MoveMemory {...props} />
      <IconButton
        aria-label="Edit memory"
        data-testid={`ai-memory-edit-${memory.id}`}
        onClick={() => handlers.onRequestEdit(memory)}
      >
        <PencilSimpleIcon size={16} />
      </IconButton>
      <IconButton
        aria-label="Delete memory"
        data-testid={`ai-memory-delete-${memory.id}`}
        onClick={() => handlers.onRequestDelete(memory)}
      >
        <TrashIcon size={16} />
      </IconButton>
    </div>
  )
}
