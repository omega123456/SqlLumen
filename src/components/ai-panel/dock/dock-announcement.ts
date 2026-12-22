import { needsApproval } from '../query-status'
import type { DockView, DockWork } from './dock-model'
import { outcomeNotice } from './outcome-notices'

function decisionAnnouncement(waitingCount: number): string {
  if (waitingCount === 1) return '1 read needs your decision'
  return `${waitingCount} reads need your decision`
}

function failedStopAnnouncement(work: DockWork[]): string {
  const announcements = work.flatMap(({ operation: { state } }) =>
    state.state === 'stopFailed' ? [`Stop failed: ${state.message}`] : []
  )
  return announcements.join('. ')
}

export function dockAnnouncement(view: DockView): string {
  if (view.kind === 'decisions')
    return decisionAnnouncement(view.reads.filter(needsApproval).length)
  if (view.kind === 'work') return failedStopAnnouncement(view.work)
  if (view.kind === 'connectionError') return view.message
  if (view.kind === 'idle') return ''
  const { outcome } = view
  if (outcome.outcome === 'stopped') return ''
  const { title, text } = outcomeNotice(outcome)
  return `${title}. ${text}`
}
