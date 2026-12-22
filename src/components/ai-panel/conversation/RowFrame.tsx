import type { ComponentType, ReactNode } from 'react'
import { CaretDownIcon, CaretRightIcon, type IconProps } from '@phosphor-icons/react'
import { joinClassNames } from '../../../lib/class-names'
import {
  ASSISTANT_QUIET,
  ASSISTANT_ROW_BUTTON,
  ASSISTANT_STRONG,
  QUERY_TONE_CLASSES,
} from '../../../lib/class-names-assistant'
import { Button } from '../../common/Button'
import type { CallDescription } from '../tool-evidence-model'
import type { StepStatus } from './step-status'

const ROW_ICON_SIZE = 14
const CARET_SIZE = 12
const NAME_SEPARATOR = ', '

export interface RowToggle {
  isOpen: boolean
  onToggle: () => void
}

export interface RowFrameProps {
  icon: ComponentType<IconProps>
  description: CallDescription
  status?: StepStatus
  details?: ReactNode
  toggle: RowToggle
}

function RowCaret({ isOpen }: { isOpen: boolean }) {
  const Caret = isOpen ? CaretDownIcon : CaretRightIcon
  return <Caret size={CARET_SIZE} aria-hidden />
}

function RowContent({ icon: Icon, description, status, details, toggle }: RowFrameProps) {
  return (
    <>
      <Icon
        size={ROW_ICON_SIZE}
        className={joinClassNames(['shrink-0', ASSISTANT_QUIET])}
        aria-hidden
      />
      <span className={joinClassNames(['shrink-0 text-row', ASSISTANT_QUIET])}>
        {description.verb}
      </span>{' '}
      <span
        className={joinClassNames(['min-w-0 flex-1 truncate text-row', ASSISTANT_STRONG])}
        title={description.object}
      >
        {description.object}
      </span>{' '}
      {status?.text && (
        <span
          className={joinClassNames([
            'shrink-0 text-meta tabular-nums',
            QUERY_TONE_CLASSES[status.tone],
          ])}
        >
          {status.text}
        </span>
      )}
      <span className={joinClassNames(['flex w-3 shrink-0 justify-center', ASSISTANT_QUIET])}>
        {details && <RowCaret isOpen={toggle.isOpen} />}
      </span>
    </>
  )
}

function rowName({ description, status }: RowFrameProps): string {
  const call = `${description.verb} ${description.object}`
  return [call, status?.text].filter(Boolean).join(NAME_SEPARATOR)
}

export function RowFrame(props: RowFrameProps) {
  const { details, toggle } = props
  if (!details) {
    return (
      <div className="flex h-7 items-center gap-2 px-1.5">
        <RowContent {...props} />
      </div>
    )
  }
  return (
    <>
      <Button
        variant="bare"
        aria-expanded={toggle.isOpen}
        aria-label={rowName(props)}
        className={joinClassNames([ASSISTANT_ROW_BUTTON, 'h-7 gap-2 px-1.5'])}
        onClick={toggle.onToggle}
      >
        <RowContent {...props} />
      </Button>
      {toggle.isOpen && details}
    </>
  )
}
