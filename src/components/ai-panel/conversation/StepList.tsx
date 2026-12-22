import { useRef, useState, type ReactNode } from 'react'
import { ShieldCheckIcon } from '@phosphor-icons/react'
import { joinClassNames } from '../../../lib/class-names'
import {
  ASSISTANT_QUIET,
  ASSISTANT_ROW_BUTTON,
  ASSISTANT_STRONG,
} from '../../../lib/class-names-assistant'
import { Button } from '../../common/Button'
import type { WorkRow } from './conversation-turns'
import { MemoriesRow, SkillRow, ThoughtRow } from './InfoRow'
import { foldedRowCount } from './row-folding'
import type { RowToggle } from './RowFrame'
import { StepRow } from './StepRow'
import type { RowDisclosure } from './use-turn-disclosure'

const NOTICE_ICON_SIZE = 14

function NoticeRow({ text }: { text: string }) {
  return (
    <li
      className={joinClassNames(['flex items-start gap-2 px-1.5 py-1 text-row', ASSISTANT_QUIET])}
      data-testid="ai-hook-notice"
    >
      <ShieldCheckIcon size={NOTICE_ICON_SIZE} className="mt-0.5 shrink-0" aria-hidden />
      <span className="min-w-0 wrap-anywhere">{text}</span>
    </li>
  )
}

function NoteRow({ text }: { text: string }) {
  return (
    <li
      className={joinClassNames([
        'px-1.5 py-1 text-row wrap-anywhere whitespace-pre-wrap',
        ASSISTANT_STRONG,
      ])}
      data-testid="ai-step-note"
    >
      {text.trim()}
    </li>
  )
}

function renderRow(row: WorkRow, toggle: RowToggle): ReactNode {
  if (row.kind === 'call') return <StepRow key={row.key} row={row} toggle={toggle} />
  if (row.kind === 'thought') return <ThoughtRow key={row.key} row={row} toggle={toggle} />
  if (row.kind === 'skill') return <SkillRow key={row.key} run={row.run} toggle={toggle} />
  if (row.kind === 'note') return <NoteRow key={row.key} text={row.text} />
  if (row.kind === 'notice') return <NoticeRow key={row.key} text={row.text} />
  return <MemoriesRow key={row.key} memories={row.memories} toggle={toggle} />
}

export interface StepListProps {
  rows: WorkRow[]
  disclosure: RowDisclosure
  isWorking: boolean
}

export function StepList({ rows, disclosure, isWorking }: StepListProps) {
  const [showsEarlier, setShowsEarlier] = useState(false)
  const listRef = useRef<HTMLUListElement>(null)
  const foldsRows = isWorking && !showsEarlier
  const foldedCount = foldsRows ? foldedRowCount(rows) : 0

  const showEarlierRows = () => {
    listRef.current?.focus()
    setShowsEarlier(true)
  }

  return (
    <ul
      ref={listRef}
      tabIndex={-1}
      className="-mx-1.5 flex flex-col outline-none"
      aria-live="off"
      data-testid="ai-step-list"
    >
      {foldedCount > 0 && (
        <li>
          <Button
            variant="bare"
            onClick={showEarlierRows}
            className={joinClassNames([
              ASSISTANT_ROW_BUTTON,
              'h-7 px-1.5 text-row',
              ASSISTANT_QUIET,
            ])}
          >
            <span className="pl-5.5">Show {foldedCount} earlier steps</span>
          </Button>
        </li>
      )}
      {rows.slice(foldedCount).map((row) =>
        renderRow(row, {
          isOpen: disclosure.openRows.includes(row.key),
          onToggle: () => disclosure.toggleRow(row.key),
        })
      )}
    </ul>
  )
}
