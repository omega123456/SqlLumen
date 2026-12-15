import { memo } from 'react'
import { ShieldCheck } from '@phosphor-icons/react'
import type { RecordedResult } from '../../lib/ai-commands'
import {
  ASSISTANT_ACCENT_ICON,
  ASSISTANT_META,
  ASSISTANT_SNIPPET,
  ASSISTANT_SNIPPET_CODE,
  ASSISTANT_SNIPPET_HEADER,
} from '../../lib/class-names-assistant'
import {
  DEFAULT_TOOL_ICON,
  TOOL_ICONS,
  describeEvidence,
  isLargeResult,
  resultSizeLabel,
  shortExcerpt,
  type EvidenceItem,
} from './tool-evidence-model'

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

export const ToolEvidence = memo(function ToolEvidence({ item }: { item: EvidenceItem }) {
  const Icon = TOOL_ICONS[item.tool] ?? DEFAULT_TOOL_ICON
  return (
    <div className="flex flex-col gap-2" data-testid="ai-tool-evidence" data-state={item.state}>
      <div className={ASSISTANT_META}>
        <Icon size={14} className={ASSISTANT_ACCENT_ICON} aria-hidden />
        <span className="wrap-anywhere">{describeEvidence(item)}</span>
      </div>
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
