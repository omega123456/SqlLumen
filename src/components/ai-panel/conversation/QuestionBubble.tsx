import { BookOpenTextIcon } from '@phosphor-icons/react'

const SKILL_ICON_SIZE = 12

export interface QuestionBubbleProps {
  text: string
  skill: string | null
}

function SkillPill({ name }: { name: string }) {
  return (
    <span className="mr-1.5 inline-flex h-6 items-center gap-1 rounded-pill bg-light-primary-a12 px-2 align-middle text-size-caption font-semibold text-light-primary dark:bg-dark-primary-a12 dark:text-dark-primary">
      <BookOpenTextIcon size={SKILL_ICON_SIZE} aria-hidden />/{name}
    </span>
  )
}

export function QuestionBubble({ text, skill }: QuestionBubbleProps) {
  return (
    <div
      className="max-w-17/20 self-end rounded-t-overlay rounded-bl-overlay rounded-br-track bg-light-fill-accent-tint px-3 py-2 text-body wrap-break-word whitespace-pre-wrap text-light-on-surface dark:bg-dark-fill-accent-tint dark:text-dark-on-surface"
      data-testid={skill ? 'ai-user-skill-bubble' : 'ai-message-user'}
    >
      {skill && <SkillPill name={skill} />}
      {text}
    </div>
  )
}
