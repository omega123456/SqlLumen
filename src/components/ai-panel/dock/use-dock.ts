import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAssistantStore, type LiveTurn } from '../../../stores/ai-store/sessions'
import { useChatOperations } from '../use-chat-operations'
import {
  decisionBatch,
  dockView,
  runningWork,
  type DockContents,
  type DockTurn,
  type DockView,
  type LiveToolEntry,
} from './dock-model'
import { useVisibleWork } from './use-visible-work'

const NO_TOOL_CALLS: LiveToolEntry[] = []

function toolCallsOf(live: LiveTurn | undefined): LiveToolEntry[] {
  if (!live) return NO_TOOL_CALLS
  return live.entries.filter((entry) => entry.kind === 'tool')
}

function useDockTurn(chatId: string | null): DockTurn | null {
  const turnId = useAssistantStore((state) =>
    chatId ? state.liveTurns[chatId]?.turnId : undefined
  )
  const toolCalls = useAssistantStore(
    useShallow((state) => toolCallsOf(chatId ? state.liveTurns[chatId] : undefined))
  )
  return useMemo(
    () => (turnId === undefined ? null : { turnId: turnId, toolCalls: toolCalls }),
    [turnId, toolCalls]
  )
}

export interface DockTarget {
  connectionId: string
  chatId: string | null
}

export function useDock({ connectionId, chatId }: DockTarget): DockView {
  const operations = useChatOperations(chatId)
  const turn = useDockTurn(chatId)
  const connectionError = useAssistantStore((state) => state.connectionErrors[connectionId] ?? null)
  const outcome = useAssistantStore((state) => (chatId ? state.outcomes[chatId] : undefined))
  const decisions = useMemo(
    () => decisionBatch({ operations: operations, turn: turn }),
    [operations, turn]
  )
  const work = useMemo(() => runningWork(operations), [operations])
  const visible = useVisibleWork({ work: work, isDeciding: decisions.length > 0 })

  const contents: DockContents = {
    decisions: decisions,
    work: visible.work,
    connectionError: connectionError,
    outcome: outcome,
  }
  if (!visible.isHeld) return dockView(contents)
  const viewWithoutHeldWork = dockView({ ...contents, work: [] })
  return viewWithoutHeldWork.kind === 'idle' ? dockView(contents) : viewWithoutHeldWork
}
