import { memo, useRef, useState, type RefObject } from 'react'
import { CaretDownIcon, CaretRightIcon, ShieldCheck } from '@phosphor-icons/react'
import { MEMORY_TYPE_LABELS } from '../../lib/ai-memory-commands'
import { joinClassNames } from '../../lib/class-names'
import {
  ACTIVITY_ROW_INDENT,
  ASSISTANT_ACCENT_ICON,
  ASSISTANT_META,
  ASSISTANT_ROW_ACTION,
} from '../../lib/class-names-assistant'
import { FOCUS_RING } from '../../lib/focus-ring'
import { Button } from '../common/Button'
import { LiveCallEvidence } from './LiveCallEvidence'
import { liveCallAnnouncement } from './live-call-model'
import {
  describeEvidence,
  isFailedCall,
  memoryWriteDetails,
  type EvidenceItem,
  type LiveCallOperation,
  type MemoryWriteDetails,
} from './tool-evidence-model'
import { ToolIcon } from './ToolIcon'
import { useLiveCallMemory, useTrailingFocusHandoff } from './use-live-call'

const SMALL_ICON_SIZE = 12

function MemoryWriteCard({ details }: { details: MemoryWriteDetails }) {
  return (
    <div
      data-testid="ai-memory-write-details"
      className={joinClassNames([
        'flex flex-col gap-1 rounded-card bg-light-surface-container-lowest px-3 py-2 dark:bg-dark-surface-container-lowest',
        ACTIVITY_ROW_INDENT,
      ])}
    >
      {details.memoryType && (
        <span className="text-size-caption font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {MEMORY_TYPE_LABELS[details.memoryType]}
        </span>
      )}
      {details.content && (
        <p className="text-meta whitespace-pre-wrap text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {details.content}
        </p>
      )}
    </div>
  )
}

const MEMORY_TOGGLE = joinClassNames([ASSISTANT_ROW_ACTION, 'ml-auto py-0.5', FOCUS_RING])

interface SettledToolEvidenceProps {
  item: EvidenceItem
  rowRef: RefObject<HTMLDivElement | null>
  wasLive: boolean
}

function SettledToolEvidence({ item, rowRef, wasLive }: SettledToolEvidenceProps) {
  const [open, setOpen] = useState(false)
  const memoryDetails = memoryWriteDetails(item)
  const Caret = open ? CaretDownIcon : CaretRightIcon
  return (
    <div
      ref={rowRef}
      tabIndex={wasLive ? -1 : undefined}
      className="flex flex-col gap-2 outline-none"
      data-testid="ai-tool-evidence"
      data-state={item.state}
    >
      <div className={ASSISTANT_META}>
        <ToolIcon tool={item.tool} />
        <span className="wrap-anywhere">{describeEvidence(item)}</span>
        {memoryDetails && (
          <Button
            variant="bare"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            data-testid="ai-memory-write-toggle"
            className={MEMORY_TOGGLE}
          >
            <Caret size={SMALL_ICON_SIZE} aria-hidden />
            {open ? 'Hide' : 'Show'}
          </Button>
        )}
      </div>
      {open && memoryDetails && <MemoryWriteCard details={memoryDetails} />}
    </div>
  )
}

function callAnnouncement(item: EvidenceItem, shown: LiveCallOperation | null): string {
  if (shown) return liveCallAnnouncement(shown)
  if (isFailedCall(item)) return describeEvidence(item)
  return ''
}

export const ToolEvidence = memo(function ToolEvidence({ item }: { item: EvidenceItem }) {
  const rowRef = useRef<HTMLDivElement>(null)
  const liveCall = useLiveCallMemory(item.live ?? null)
  const trailingRef = useTrailingFocusHandoff(rowRef)
  return (
    <>
      {liveCall.shown ? (
        <LiveCallEvidence
          item={item}
          live={liveCall.shown}
          startedAt={liveCall.startedAt}
          rowRef={rowRef}
          trailingRef={trailingRef}
        />
      ) : (
        <SettledToolEvidence item={item} rowRef={rowRef} wasLive={liveCall.wasLive} />
      )}
      {liveCall.wasLive && (
        <span className="sr-only" role="status">
          {callAnnouncement(item, liveCall.shown)}
        </span>
      )}
    </>
  )
})

export const HookNotice = memo(function HookNotice({ text }: { text: string }) {
  return (
    <div className={ASSISTANT_META} data-testid="ai-hook-notice">
      <ShieldCheck size={14} className={ASSISTANT_ACCENT_ICON} aria-hidden />
      <span className="wrap-anywhere">{text}</span>
    </div>
  )
})
