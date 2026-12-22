import { useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { WarningCircle } from '@phosphor-icons/react'
import type { ChatContext } from '../../lib/ai-commands'
import { joinClassNames } from '../../lib/class-names'
import {
  AI_CONTEXT_METER_TOOLTIP,
  AI_CONTEXT_METER_TRIGGER,
  AI_CONTEXT_TONE_TEXT,
} from '../../lib/class-names-ai'
import { FOCUS_RING } from '../../lib/focus-ring'
import { useDismissOnOutsideClick } from '../../hooks/use-dismiss-on-outside-click'
import { Button } from '../common/Button'
import {
  accessibleName,
  percentLabel,
  readMeter,
  tooltipLine,
  type MeterReading,
} from './context-meter-model'
import { ContextMeterPanel } from './ContextMeterPanel'
import { ContextMeterRing } from './ContextMeterRing'

const FAILED_ICON_SIZE = 16
const LABEL_PREFIX = 'Context'

type Overlay = 'none' | 'tooltip' | 'panel'

const WRAPPER_CLASSES: Record<Overlay, string> = {
  none: 'relative inline-flex',
  tooltip: 'relative inline-flex',
  panel: 'inline-flex',
}

function overlayOnPointerEnter(overlay: Overlay): Overlay {
  return overlay === 'panel' ? 'panel' : 'tooltip'
}

function overlayOnPointerLeave(overlay: Overlay): Overlay {
  return overlay === 'tooltip' ? 'none' : overlay
}

function overlayOnClick(overlay: Overlay): Overlay {
  return overlay === 'panel' ? 'none' : 'panel'
}

interface MeterOverlay {
  overlay: Overlay
  wrapperRef: RefObject<HTMLSpanElement | null>
  triggerRef: RefObject<HTMLButtonElement | null>
  show: (next: (overlay: Overlay) => Overlay) => void
  closeOnEscape: (event: KeyboardEvent<HTMLSpanElement>) => void
}

function useMeterOverlay(): MeterOverlay {
  const [overlay, setOverlay] = useState<Overlay>('none')
  const wrapperRef = useRef<HTMLSpanElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  useDismissOnOutsideClick({
    ref: wrapperRef,
    active: overlay === 'panel',
    onDismiss: () => setOverlay('none'),
  })
  const closeOnEscape = (event: KeyboardEvent<HTMLSpanElement>) => {
    if (event.key !== 'Escape') return
    if (overlay === 'none') return
    event.stopPropagation()
    setOverlay('none')
    triggerRef.current?.focus()
  }
  return {
    overlay: overlay,
    wrapperRef: wrapperRef,
    triggerRef: triggerRef,
    show: setOverlay,
    closeOnEscape: closeOnEscape,
  }
}

function MeterGlyph({ reading }: { reading: MeterReading }) {
  if (reading.failed) {
    return <WarningCircle size={FAILED_ICON_SIZE} weight="fill" aria-hidden className="shrink-0" />
  }
  return <ContextMeterRing fraction={reading.fraction} tone={reading.tone} />
}

export interface ContextMeterProps {
  connectionId: string
  context: ChatContext
}

export function ContextMeter({ connectionId, context }: ContextMeterProps) {
  const { overlay, wrapperRef, triggerRef, show, closeOnEscape } = useMeterOverlay()
  const tooltipId = useId()
  const panelId = useId()
  const reading = readMeter(context)
  return (
    <span
      ref={wrapperRef}
      className={WRAPPER_CLASSES[overlay]}
      onKeyDown={closeOnEscape}
      onMouseEnter={() => show(overlayOnPointerEnter)}
      onMouseLeave={() => show(overlayOnPointerLeave)}
    >
      <Button
        ref={triggerRef}
        variant="bare"
        aria-label={accessibleName(reading)}
        aria-describedby={overlay === 'tooltip' ? tooltipId : undefined}
        aria-expanded={overlay === 'panel'}
        aria-controls={panelId}
        onClick={() => show(overlayOnClick)}
        onFocus={() => show(overlayOnPointerEnter)}
        onBlur={() => show(overlayOnPointerLeave)}
        className={joinClassNames([
          AI_CONTEXT_METER_TRIGGER,
          AI_CONTEXT_TONE_TEXT[reading.tone],
          FOCUS_RING,
        ])}
        data-testid="ai-context-meter"
        data-tone={reading.tone}
      >
        <MeterGlyph reading={reading} />
        {reading.tone !== 'quiet' && (
          <span>
            {LABEL_PREFIX} {percentLabel(reading)}
          </span>
        )}
      </Button>
      {overlay === 'tooltip' && (
        <span id={tooltipId} role="tooltip" className={AI_CONTEXT_METER_TOOLTIP}>
          {tooltipLine(reading)}
        </span>
      )}
      {overlay === 'panel' && (
        <ContextMeterPanel
          id={panelId}
          connectionId={connectionId}
          context={context}
          reading={reading}
        />
      )}
    </span>
  )
}
