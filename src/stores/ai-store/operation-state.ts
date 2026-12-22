import type { OperationSnapshot } from '../../lib/ai-commands'

export interface OperationStateSince {
  state: OperationSnapshot['state']['state']
  since: number
}

export function withStateSince(
  previous: Record<string, OperationStateSince>,
  operations: Record<string, OperationSnapshot>
): Record<string, OperationStateSince> {
  const now = Date.now()
  const next: Record<string, OperationStateSince> = {}
  for (const [operationId, operation] of Object.entries(operations)) {
    const known = previous[operationId]
    const unchanged = known?.state === operation.state.state
    next[operationId] = unchanged ? known : { state: operation.state.state, since: now }
  }
  return next
}
