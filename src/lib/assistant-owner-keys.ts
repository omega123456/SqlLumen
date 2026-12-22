import type { AssistantScope } from './ai-instructions-commands'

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
