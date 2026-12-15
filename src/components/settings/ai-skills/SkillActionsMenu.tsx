import { useRef, useState } from 'react'
import { DotsThreeIcon, TrashIcon } from '@phosphor-icons/react'
import {
  CONTEXT_MENU,
  CONTEXT_MENU_ICON,
  contextMenuItemClassName,
} from '../../../lib/class-names-menu'
import { useDismissOnOutsideClick } from '../../../hooks/use-dismiss-on-outside-click'
import { Button } from '../../common/Button'

const TRIGGER_ICON_SIZE = 16
const MENU_ICON_SIZE = 18

interface MenuPoint {
  x: number
  y: number
}

function belowRightOf(element: Element): MenuPoint {
  const anchor = element.getBoundingClientRect()
  return { x: anchor.left, y: anchor.bottom }
}

export interface SkillActionsMenuProps {
  skillName: string
  onDelete: () => void
}

export function SkillActionsMenu({ skillName, onDelete }: SkillActionsMenuProps) {
  const [point, setPoint] = useState<MenuPoint | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  useDismissOnOutsideClick({
    ref: menuRef,
    active: point !== null,
    onDismiss: () => setPoint(null),
    options: { closeOnEscape: true },
  })
  return (
    <>
      <Button
        variant="subtle"
        aria-label={`More actions for /${skillName}`}
        aria-haspopup="menu"
        aria-expanded={point !== null}
        data-testid={`ai-skill-more-${skillName}`}
        onClick={(event) => setPoint(belowRightOf(event.currentTarget))}
      >
        <DotsThreeIcon size={TRIGGER_ICON_SIZE} aria-hidden />
      </Button>
      {point && (
        <div
          ref={menuRef}
          role="menu"
          className={CONTEXT_MENU}
          style={{ left: point.x, top: point.y }}
        >
          <Button
            variant="bare"
            role="menuitem"
            className={contextMenuItemClassName(true)}
            data-testid={`ai-skill-delete-${skillName}`}
            onClick={() => {
              setPoint(null)
              onDelete()
            }}
          >
            <TrashIcon className={CONTEXT_MENU_ICON} size={MENU_ICON_SIZE} aria-hidden />
            <span>Delete…</span>
          </Button>
        </div>
      )}
    </>
  )
}
