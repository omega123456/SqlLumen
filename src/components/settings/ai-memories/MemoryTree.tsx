import { useId, useState } from 'react'
import {
  CaretDownIcon,
  CaretRightIcon,
  DatabaseIcon,
  FolderOpenIcon,
  GlobeIcon,
  PlusIcon,
  type Icon,
} from '@phosphor-icons/react'
import type { AiMemory, MemoryScope } from '../../../lib/ai-memory-commands'
import { joinClassNames } from '../../../lib/class-names'
import { FOCUS_RING } from '../../../lib/focus-ring'
import type { ConnectionGroup, SavedConnection } from '../../../types/connection'
import { Button } from '../../common/Button'
import { MemoryAddArea, MemoryDropSkeleton } from '../memory/MemorySectionParts'
import type { MemoryOwner } from '../memory/memory-section-model'
import { useMemoryAddForm } from '../memory/use-memory-add-form'
import { useMemoryDropTarget } from '../memory/use-memory-drop-target'
import { SavedMemory } from './SavedMemory'
import type { MemoryStore } from './memory-store'
import type { MemoryMove } from './use-memory-actions'
import type { MemoryDragState } from './use-memory-drag-state'

export interface MemoryTreeHandlers {
  dragState: MemoryDragState
  onRequestDelete: (memory: AiMemory) => void
  onAdd: (scope: MemoryScope, content: string, ownerId?: string) => Promise<void>
  onMove: (move: MemoryMove) => Promise<void>
}

interface MemoryTreeProps {
  memories: MemoryStore
  connectionGroups: ConnectionGroup[]
  savedConnections: SavedConnection[]
  handlers: MemoryTreeHandlers
}

export interface MemorySection {
  key: string
  owner: MemoryOwner
  title: string
  destinationLabel: string
  description: string
  icon: Icon
  memories: AiMemory[]
}

function memorySections({
  memories,
  connectionGroups,
  savedConnections,
}: MemoryTreeProps): MemorySection[] {
  const groupNames = new Map(connectionGroups.map((group) => [group.id, group.name]))
  const sections: MemorySection[] = [
    {
      key: 'global',
      owner: { scope: 'global' },
      title: 'Global',
      destinationLabel: 'Global',
      description: 'Used in every connection.',
      icon: GlobeIcon,
      memories: memories.global,
    },
  ]
  for (const group of connectionGroups) {
    sections.push({
      key: `group-${group.id}`,
      owner: { scope: 'group', groupId: group.id },
      title: group.name,
      destinationLabel: `Group: ${group.name}`,
      description: 'Used in every connection in this group.',
      icon: FolderOpenIcon,
      memories: memories.group[group.id] ?? [],
    })
  }
  for (const connection of savedConnections) {
    const groupName = connection.groupId ? groupNames.get(connection.groupId) : undefined
    const description = groupName ?? 'No group'
    sections.push({
      key: `connection-${connection.id}`,
      owner: { scope: 'connection', connectionId: connection.id },
      title: connection.name,
      description: description,
      destinationLabel: `Connection: ${connection.name} (${description})`,
      icon: DatabaseIcon,
      memories: memories.connection[connection.id] ?? [],
    })
  }
  return sections
}

interface MemoryCardProps {
  section: MemorySection
  sections: MemorySection[]
  handlers: MemoryTreeHandlers
}

function AddMemory({ section, handlers }: MemoryCardProps) {
  const formId = useId()
  const { scope, connectionId, groupId } = section.owner
  const { form, textareaRef, addTriggerRef } = useMemoryAddForm((content) =>
    handlers.onAdd(scope, content, connectionId ?? groupId)
  )
  if (form.addOpen) {
    return (
      <MemoryAddArea
        sectionKey={section.key}
        formId={formId}
        addForm={form}
        textareaRef={textareaRef}
        addTriggerRef={addTriggerRef}
      />
    )
  }
  return (
    <Button
      variant="subtle"
      ref={addTriggerRef}
      data-testid={`ai-memory-add-trigger-${section.key}`}
      onClick={form.openAdd}
    >
      <PlusIcon size={16} aria-hidden /> Add memory
    </Button>
  )
}

function MemoryCard(props: MemoryCardProps) {
  const { section, handlers } = props
  const { key, owner, title, description, icon: ScopeIcon, memories } = section
  const [expanded, setExpanded] = useState(owner.scope === 'global')
  const bodyId = useId()
  const drop = useMemoryDropTarget({ ...handlers.dragState, sectionKey: key, owner: owner })
  const Caret = expanded ? CaretDownIcon : CaretRightIcon
  const count = memories.length === 1 ? '1 memory' : `${memories.length} memories`
  return (
    <div
      className="rounded-card border border-light-stroke-card bg-light-surface-container-high dark:border-dark-stroke-card dark:bg-dark-surface-container-high"
      data-testid={`ai-memory-section-${key}`}
      data-drop-state={drop.isDragOver ? 'dropTarget' : 'idle'}
      onDragOver={drop.handleDragOver}
      onDragLeave={drop.handleDragLeave}
      onDrop={drop.handleDrop}
    >
      <Button
        variant="bare"
        aria-label={`${title} ${description} ${count}`}
        aria-expanded={expanded}
        aria-controls={bodyId}
        data-testid={`ai-memory-section-toggle-${key}`}
        className={joinClassNames([
          'flex min-h-17 w-full cursor-pointer items-center gap-4 rounded-card px-4 py-3 text-left hover:bg-light-fill-subtle-hover dark:hover:bg-dark-fill-subtle-hover',
          FOCUS_RING,
        ])}
        onClick={() => setExpanded(!expanded)}
      >
        <ScopeIcon size={20} className="shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 wrap-anywhere">
          <span className="block text-body">{title}</span>
          <span className="block text-caption text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {description}
          </span>
        </span>
        <span className="text-caption text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {count}
        </span>
        <Caret size={14} aria-hidden />
      </Button>
      {drop.isDragOver && <MemoryDropSkeleton sectionKey={key} />}
      <div id={bodyId} hidden={!expanded}>
        {expanded && <MemoryBody {...props} />}
      </div>
    </div>
  )
}

function MemoryBody(props: MemoryCardProps) {
  const { section, sections, handlers } = props
  const destinations = sections.filter((candidate) => candidate !== section)
  return (
    <>
      {section.memories.length === 0 && (
        <p
          data-testid={`ai-memory-empty-${section.key}`}
          className="border-t border-light-stroke-divider py-3 pl-13 text-caption text-light-on-surface-variant dark:border-dark-stroke-divider dark:text-dark-on-surface-variant"
        >
          No memories
        </p>
      )}
      {section.memories.map((memory) => (
        <SavedMemory
          key={memory.id}
          memory={memory}
          destinations={destinations}
          handlers={handlers}
        />
      ))}
      <div className="border-t border-light-stroke-divider py-2 pr-4 pl-11 dark:border-dark-stroke-divider">
        <AddMemory {...props} />
      </div>
    </>
  )
}

export function MemoryTree(props: MemoryTreeProps) {
  const sections = memorySections(props)
  return (
    <div className="flex flex-col gap-0.5" data-testid="ai-memory-scopes">
      {sections.map((section) => (
        <MemoryCard
          key={section.key}
          section={section}
          sections={sections}
          handlers={props.handlers}
        />
      ))}
    </div>
  )
}
