import { DatabaseIcon, FolderOpenIcon, GlobeIcon } from '@phosphor-icons/react'
import type { AssistantScope } from '../../../lib/ai-instructions-commands'
import type { ConnectionGroup, SavedConnection } from '../../../types/connection'
import type { ScopeCardHeading } from '../ScopeCardHeader'

export interface ScopeTarget {
  scope: AssistantScope
  ownerId: string | null
  qualifiedLabel: string
  heading: ScopeCardHeading
}

export interface ScopeTargetSource {
  connection: SavedConnection | null
  groups: readonly ConnectionGroup[]
  connections: readonly SavedConnection[]
}

const GLOBAL_TARGET: ScopeTarget = {
  scope: 'global',
  ownerId: null,
  qualifiedLabel: 'Global',
  heading: { icon: GlobeIcon, title: 'Global', description: 'Every connection' },
}

function connectionCountLabel(count: number): string {
  return count === 1 ? '1 connection' : `${count} connections`
}

function groupTarget(source: ScopeTargetSource, group: ConnectionGroup): ScopeTarget {
  const members = source.connections.filter((candidate) => candidate.groupId === group.id)
  return {
    scope: 'group',
    ownerId: group.id,
    qualifiedLabel: `Group: ${group.name}`,
    heading: {
      icon: FolderOpenIcon,
      title: group.name,
      description: `Group · ${connectionCountLabel(members.length)}`,
    },
  }
}

function connectionTarget(connection: SavedConnection): ScopeTarget {
  return {
    scope: 'connection',
    ownerId: connection.id,
    qualifiedLabel: `Connection: ${connection.name}`,
    heading: { icon: DatabaseIcon, title: connection.name, description: 'Connection' },
  }
}

export function scopeTargets(source: ScopeTargetSource): ScopeTarget[] {
  const { connection } = source
  if (!connection) return [GLOBAL_TARGET]
  const group = source.groups.find((candidate) => candidate.id === connection.groupId)
  const groupTargets = group ? [groupTarget(source, group)] : []
  return [GLOBAL_TARGET, ...groupTargets, connectionTarget(connection)]
}

export function ownerKey(scope: AssistantScope, ownerId: string | null): string {
  return `${scope}:${ownerId ?? ''}`
}

export interface OwnedRecord {
  scope: AssistantScope
  groupId: string | null
  connectionId: string | null
}

export function recordOwnerKey(record: OwnedRecord): string {
  return ownerKey(record.scope, record.groupId ?? record.connectionId)
}

export function connectionDescription(
  connection: SavedConnection,
  groups: readonly ConnectionGroup[]
): string {
  const group = groups.find((candidate) => candidate.id === connection.groupId)
  return group ? `Group: ${group.name}` : 'No group'
}

export function formatCharacterCount(count: number, limit: number): string {
  return `${count.toLocaleString()} / ${limit.toLocaleString()}`
}
