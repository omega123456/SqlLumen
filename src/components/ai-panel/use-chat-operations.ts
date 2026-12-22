import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { ApprovalSnapshot, OperationSnapshot } from '../../lib/ai-commands'
import {
  useAssistantStore,
  type AssistantStoreState,
  type FinishedOperation,
  type OperationStateSince,
} from '../../stores/ai-store/sessions'
import type { ChatOperations } from './chat-timeline-reviews'

function selectApprovals(state: AssistantStoreState, chatId: string | null): ApprovalSnapshot[] {
  return Object.values(state.approvals).filter(
    (approval) => approval.request.identity.chat === chatId
  )
}

function selectOperations(state: AssistantStoreState, chatId: string | null): OperationSnapshot[] {
  return Object.values(state.operations).filter((operation) => operation.identity.chat === chatId)
}

function selectOperationsSince(
  state: AssistantStoreState,
  chatId: string | null
): Record<string, OperationStateSince> {
  const matched: Record<string, OperationStateSince> = {}
  for (const { operationId } of selectOperations(state, chatId)) {
    const since = state.operationsSince[operationId]
    if (since) matched[operationId] = since
  }
  return matched
}

function selectFinishedOperations(
  state: AssistantStoreState,
  chatId: string | null
): FinishedOperation[] {
  return Object.values(state.finishedOperations).filter(
    (finished) => finished.operation.identity.chat === chatId
  )
}

export function useChatOperations(chatId: string | null): ChatOperations {
  const approvals = useAssistantStore(useShallow((state) => selectApprovals(state, chatId)))
  const operations = useAssistantStore(useShallow((state) => selectOperations(state, chatId)))
  const operationsSince = useAssistantStore(
    useShallow((state) => selectOperationsSince(state, chatId))
  )
  const finishedOperations = useAssistantStore(
    useShallow((state) => selectFinishedOperations(state, chatId))
  )
  return useMemo(
    () => ({
      approvals: approvals,
      operations: operations,
      operationsSince: operationsSince,
      finishedOperations: finishedOperations,
    }),
    [approvals, operations, operationsSince, finishedOperations]
  )
}
