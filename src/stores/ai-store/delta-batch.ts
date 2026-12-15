import type { AssistantEvent, AssistantEventPayload } from '../../lib/ai-commands'

type DeltaPayload = Extract<AssistantEventPayload, { kind: 'textDelta' | 'thinkingDelta' }>

export type DeltaEvent = AssistantEvent & {
  payload: DeltaPayload
}

export function isDeltaEvent(event: AssistantEvent): event is DeltaEvent {
  return event.payload.kind === 'textDelta' || event.payload.kind === 'thinkingDelta'
}

function canCoalesceDelta(previous: DeltaEvent | undefined, next: DeltaEvent): boolean {
  if (!previous) return false
  const sameScope =
    previous.session === next.session && previous.chat === next.chat && previous.turn === next.turn
  if (!sameScope) return false
  return (
    previous.payload.kind === next.payload.kind && previous.payload.round === next.payload.round
  )
}

export interface FlushedDeltaBatch {
  deltas: DeltaEvent[]
  maxSequence: number
}

export class DeltaBatchQueue {
  private deltas: DeltaEvent[] = []
  private maxSequence = 0
  private frameId: number | null = null

  effectiveSequence(storeLastSequence: number): number {
    return Math.max(storeLastSequence, this.maxSequence)
  }

  recordSequence(sequence: number): void {
    this.maxSequence = Math.max(this.maxSequence, sequence)
  }

  push(event: DeltaEvent): void {
    const previous = this.deltas[this.deltas.length - 1]
    if (canCoalesceDelta(previous, event)) {
      this.deltas[this.deltas.length - 1] = {
        ...event,
        payload: {
          ...event.payload,
          text: `${previous.payload.text}${event.payload.text}`,
        },
      }
      return
    }
    this.deltas.push(event)
  }

  schedule(onFlush: () => void): void {
    if (this.frameId !== null) return
    this.frameId = requestAnimationFrame(() => {
      this.frameId = null
      onFlush()
    })
  }

  take(): FlushedDeltaBatch | null {
    this.cancelFrame()
    const isEmpty = this.deltas.length === 0 && this.maxSequence === 0
    if (isEmpty) return null
    const batch: FlushedDeltaBatch = { deltas: this.deltas, maxSequence: this.maxSequence }
    this.deltas = []
    this.maxSequence = 0
    return batch
  }

  clear(): void {
    this.cancelFrame()
    this.deltas = []
    this.maxSequence = 0
  }

  private cancelFrame(): void {
    if (this.frameId === null) return
    cancelAnimationFrame(this.frameId)
    this.frameId = null
  }
}
