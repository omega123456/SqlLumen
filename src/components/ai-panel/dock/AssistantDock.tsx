import type { ReactNode } from 'react'
import { joinClassNames, SCROLLBAR } from '../../../lib/class-names'
import { ASSISTANT_DIVIDER } from '../../../lib/class-names-assistant'
import { DecisionCard } from './DecisionCard'
import { DecisionList } from './DecisionList'
import { dockAnnouncement } from './dock-announcement'
import { DockFocusContext, useDockFocus } from './dock-focus'
import type { DockView } from './dock-model'
import { DockEdge } from './DockEdge'
import { ConnectionErrorNotice, OutcomeNotice } from './OutcomeNotice'
import { RunningRows } from './RunningRows'
import { useDock, type DockTarget } from './use-dock'

type DockSpacing = 'none' | 'compact' | 'roomy'

const SPACING_CLASSES: Record<DockSpacing, string> = {
  none: '',
  compact: 'py-2 pr-2 pl-4',
  roomy: 'px-4 pt-3 pb-3.5',
}

const DOCK_REGION = joinClassNames([
  'min-h-0 animate-fade-in overflow-y-auto border-b window-blurred:animate-fade-in-paused',
  ASSISTANT_DIVIDER,
  SCROLLBAR,
])

function isDecisionList(view: DockView): boolean {
  return view.kind === 'decisions' && view.reads.length > 1
}

function isStoppedAnswer(view: DockView): boolean {
  return view.kind === 'outcome' && view.outcome.outcome === 'stopped'
}

function dockSpacing(view: DockView): DockSpacing {
  if (view.kind === 'work') return 'compact'
  if (isStoppedAnswer(view)) return 'compact'
  if (isDecisionList(view)) return 'none'
  return 'roomy'
}

interface DockContentProps {
  view: DockView
  target: DockTarget
  onContinue: () => void
}

function DockContent({ view, target, onContinue }: DockContentProps) {
  if (view.kind === 'idle') return null
  if (view.kind === 'work') return <RunningRows work={view.work} />
  if (view.kind === 'connectionError') {
    return <ConnectionErrorNotice connectionId={target.connectionId} message={view.message} />
  }
  if (view.kind === 'outcome') {
    return <OutcomeNotice target={target} outcome={view.outcome} onContinue={onContinue} />
  }
  if (isDecisionList(view)) return <DecisionList reads={view.reads} />
  return <DecisionCard key={view.reads[0].key} read={view.reads[0]} />
}

export interface AssistantDockProps {
  target: DockTarget
  onContinue: () => void
  children: ReactNode
}

export function AssistantDock({ target, onContinue, children }: AssistantDockProps) {
  const view = useDock(target)
  const { dockRef, returnFocusRef } = useDockFocus(target.connectionId)
  const isDeciding = view.kind === 'decisions'
  return (
    <div
      ref={dockRef}
      className="flex min-h-0 shrink flex-col bg-light-surface-container-high dark:bg-dark-surface-container-high"
      data-testid="ai-dock"
      data-state={view.kind}
    >
      <DockEdge view={view} />
      {view.kind !== 'idle' && (
        <div
          key={view.kind}
          role="region"
          aria-label={isDeciding ? 'Decision needed' : 'Assistant activity'}
          className={joinClassNames([DOCK_REGION, SPACING_CLASSES[dockSpacing(view)]])}
        >
          <DockFocusContext value={returnFocusRef}>
            <DockContent view={view} target={target} onContinue={onContinue} />
          </DockFocusContext>
        </div>
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {dockAnnouncement(view)}
      </span>
      {children}
    </div>
  )
}
