import type { ReactNode } from 'react'
import { BookmarkSimpleIcon, BookOpenTextIcon, BrainIcon } from '@phosphor-icons/react'
import type { RecalledMemory } from '../../../lib/ai-commands'
import { MEMORY_TYPE_LABELS } from '../../../lib/ai-memory-commands'
import { joinClassNames, SCROLLBAR } from '../../../lib/class-names'
import {
  ASSISTANT_DETAIL_TEXT,
  ASSISTANT_STRONG,
  ASSISTANT_SUBTLE_TEXT,
} from '../../../lib/class-names-assistant'
import type { SkillRun, SkillRunner } from '../chat-timeline'
import { StreamingCursor } from '../StreamingCursor'
import type { MemoryWriteDetails } from '../tool-evidence-model'
import { useFollowStreamingContent } from '../use-follow-streaming-content'
import type { ThoughtRow as ThoughtRowModel } from './conversation-turns'
import { RowFrame, type RowToggle } from './RowFrame'

const LINE_BREAK = '\n'

const SKILL_VERBS: Record<SkillRunner, string> = {
  you: 'Ran skill',
  assistant: 'Chose skill',
}

export function RowDetails({ children }: { children: ReactNode }) {
  return <div className="flex flex-col pt-0.5 pr-1.5 pb-2 pl-7">{children}</div>
}

export function MemoryDetails({ details }: { details: MemoryWriteDetails }) {
  return (
    <RowDetails>
      {details.content && <p className={ASSISTANT_DETAIL_TEXT}>{details.content}</p>}
      {details.memoryType && (
        <span className={ASSISTANT_SUBTLE_TEXT}>{MEMORY_TYPE_LABELS[details.memoryType]}</span>
      )}
    </RowDetails>
  )
}

function RecalledMemoryItem({ memory }: { memory: RecalledMemory }) {
  const addsContent = memory.content.trim() !== memory.summary.trim()
  return (
    <li className="flex flex-col">
      <span className={joinClassNames(['text-row wrap-anywhere', ASSISTANT_STRONG])}>
        {memory.summary}
      </span>
      {addsContent && <span className={ASSISTANT_DETAIL_TEXT}>{memory.content}</span>}
      <span className={ASSISTANT_SUBTLE_TEXT}>
        {MEMORY_TYPE_LABELS[memory.memoryType]} · #{memory.id}
      </span>
    </li>
  )
}

interface MemoriesRowProps {
  memories: RecalledMemory[]
  toggle: RowToggle
}

export function MemoriesRow({ memories, toggle }: MemoriesRowProps) {
  const noun = memories.length === 1 ? 'saved memory' : 'saved memories'
  return (
    <li className="flex flex-col" data-testid="ai-recalled-memories">
      <RowFrame
        icon={BookmarkSimpleIcon}
        description={{ verb: 'Recalled', object: `${memories.length} ${noun}` }}
        toggle={toggle}
        details={
          <RowDetails>
            <ul className="flex flex-col gap-2">
              {memories.map((memory) => (
                <RecalledMemoryItem key={memory.id} memory={memory} />
              ))}
            </ul>
          </RowDetails>
        }
      />
    </li>
  )
}

export function SkillRow({ run, toggle }: { run: SkillRun; toggle: RowToggle }) {
  return (
    <li className="flex flex-col" data-testid="ai-skill-run" data-by={run.by}>
      <RowFrame
        icon={BookOpenTextIcon}
        description={{ verb: SKILL_VERBS[run.by], object: `/${run.name}` }}
        status={{ text: run.scope?.ownerLabel ?? '', tone: 'neutral' }}
        toggle={toggle}
        details={
          <RowDetails>
            <p className={ASSISTANT_DETAIL_TEXT}>{run.body}</p>
          </RowDetails>
        }
      />
    </li>
  )
}

function StreamingThought({ text }: { text: string }) {
  const { scrollRef, contentRef } = useFollowStreamingContent(true)
  return (
    <li
      ref={scrollRef}
      className={joinClassNames([
        'max-h-30 overflow-y-auto px-1.5 py-1',
        ASSISTANT_DETAIL_TEXT,
        SCROLLBAR,
      ])}
      data-testid="ai-streaming-thought"
    >
      <div ref={contentRef}>
        {text}
        <StreamingCursor />
      </div>
    </li>
  )
}

function firstLine(text: string): string {
  return text.trim().split(LINE_BREAK)[0]
}

export function ThoughtRow({ row, toggle }: { row: ThoughtRowModel; toggle: RowToggle }) {
  if (row.streaming) return <StreamingThought text={row.text} />
  return (
    <li className="flex flex-col" data-testid="ai-thought">
      <RowFrame
        icon={BrainIcon}
        description={{ verb: 'Thought', object: firstLine(row.text) }}
        toggle={toggle}
        details={
          <RowDetails>
            <p className={ASSISTANT_DETAIL_TEXT}>{row.text.trim()}</p>
          </RowDetails>
        }
      />
    </li>
  )
}
