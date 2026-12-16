import { memo, useState } from 'react'
import { CaretDownIcon, CaretRightIcon, ShieldCheck } from '@phosphor-icons/react'
import type { RecordedResult } from '../../lib/ai-commands'
import { MEMORY_TYPE_LABELS } from '../../lib/ai-memory-commands'
import { joinClassNames } from '../../lib/class-names'
import {
  ACTIVITY_ROW_INDENT,
  ASSISTANT_ACCENT_ICON,
  ASSISTANT_META,
  ASSISTANT_SNIPPET,
  ASSISTANT_SNIPPET_CODE,
  ASSISTANT_SNIPPET_HEADER,
} from '../../lib/class-names-assistant'
import { FOCUS_RING } from '../../lib/focus-ring'
import { Button } from '../common/Button'
import {
  DEFAULT_TOOL_ICON,
  TOOL_ICONS,
  describeEvidence,
  isLargeResult,
  memoryWriteDetails,
  resultSizeLabel,
  shortExcerpt,
  type EvidenceItem,
  type MemoryWriteDetails,
} from './tool-evidence-model'

const SMALL_ICON_SIZE = 12

function ResultExcerpt({ result }: { result: RecordedResult }) {
  return (
    <div className={ASSISTANT_SNIPPET} data-testid="ai-result-excerpt">
      <div className={ASSISTANT_SNIPPET_HEADER}>
        <strong className="font-semibold">{result.source.label ?? result.source.tool}</strong>
        <span>{resultSizeLabel(result)}</span>
      </div>
      {result.message && <p className="px-3 pt-2 text-meta">{result.message}</p>}
      <pre className={ASSISTANT_SNIPPET_CODE}>{shortExcerpt(result.excerpt)}</pre>
    </div>
  )
}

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

export const ToolEvidence = memo(function ToolEvidence({ item }: { item: EvidenceItem }) {
  const [open, setOpen] = useState(false)
  const Icon = TOOL_ICONS[item.tool] ?? DEFAULT_TOOL_ICON
  const memoryDetails = memoryWriteDetails(item)
  const Caret = open ? CaretDownIcon : CaretRightIcon
  return (
    <div className="flex flex-col gap-2" data-testid="ai-tool-evidence" data-state={item.state}>
      <div className={ASSISTANT_META}>
        <Icon size={14} className={ASSISTANT_ACCENT_ICON} aria-hidden />
        <span className="wrap-anywhere">{describeEvidence(item)}</span>
        {memoryDetails && (
          <Button
            variant="bare"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            data-testid="ai-memory-write-toggle"
            className={joinClassNames([
              'ml-auto inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-control px-1 py-0.5 text-meta font-semibold text-light-primary hover:bg-light-fill-subtle-hover dark:text-dark-primary dark:hover:bg-dark-fill-subtle-hover',
              FOCUS_RING,
            ])}
          >
            <Caret size={SMALL_ICON_SIZE} aria-hidden />
            {open ? 'Hide' : 'Show'}
          </Button>
        )}
      </div>
      {open && memoryDetails && <MemoryWriteCard details={memoryDetails} />}
      {isLargeResult(item.result) && <ResultExcerpt result={item.result} />}
    </div>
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
