import { useCallback, useMemo, useState, type KeyboardEvent } from 'react'
import type { SlashMenuItem } from '../../../lib/slash-commands'
import { matchSlashItems, type SlashMatch } from '../../../lib/slash-match'
import { isPlainEnterKey } from '../../../lib/input-events'

const SLASH_PREFIX = '/'
const ARGUMENT_SEPARATOR = ' '
const FIRST_INDEX = 0

type DropdownKeyAction = 'next' | 'previous' | 'select' | 'close'

interface MenuState {
  query: string
  highlightedIndex: number
}

function isSlashPrefix(text: string): boolean {
  const startsWithSlash = text.startsWith(SLASH_PREFIX)
  return startsWithSlash && !text.includes(ARGUMENT_SEPARATOR)
}

function menuStateFor(text: string): MenuState | null {
  if (!isSlashPrefix(text)) return null
  return { query: text.slice(SLASH_PREFIX.length), highlightedIndex: FIRST_INDEX }
}

function resolveDropdownKeyAction(
  event: KeyboardEvent<HTMLTextAreaElement>,
  hasMatches: boolean
): DropdownKeyAction | null {
  if (event.key === 'Escape') return 'close'
  if (!hasMatches) return null
  if (event.key === 'ArrowDown') return 'next'
  if (event.key === 'ArrowUp') return 'previous'
  if (event.key === 'Tab') return 'select'
  if (isPlainEnterKey(event)) return 'select'
  return null
}

function orderBySection(matches: SlashMatch<SlashMenuItem>[]): SlashMatch<SlashMenuItem>[] {
  const commands = matches.filter((match) => match.item.kind === 'command')
  const skills = matches.filter((match) => match.item.kind === 'skill')
  return [...commands, ...skills]
}

function wrappedIndex(index: number, count: number): number {
  return (index + count) % count
}

export interface SlashCommandDropdownOptions {
  items: readonly SlashMenuItem[]
  onPick: (item: SlashMenuItem) => void
}

export interface SlashCommandDropdown {
  showDropdown: boolean
  query: string
  matches: SlashMatch<SlashMenuItem>[]
  highlightedIndex: number
  highlightedItem: SlashMenuItem | undefined
  setHighlightedIndex: (index: number) => void
  updateDropdown: (text: string) => void
  selectCommand: (item: SlashMenuItem) => void
  handleDropdownKey: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean
}

export function useSlashCommandDropdown({
  items,
  onPick,
}: SlashCommandDropdownOptions): SlashCommandDropdown {
  const [menu, setMenu] = useState<MenuState | null>(null)
  const matches = useMemo(
    () => (menu ? orderBySection(matchSlashItems(items, menu.query)) : []),
    [items, menu]
  )
  const highlightedIndex = menu?.highlightedIndex ?? FIRST_INDEX
  const highlightedItem = matches[highlightedIndex]?.item

  const updateDropdown = useCallback((text: string) => setMenu(menuStateFor(text)), [])

  const setHighlightedIndex = useCallback((index: number) => {
    setMenu((current) => (current ? { ...current, highlightedIndex: index } : current))
  }, [])

  const selectCommand = useCallback(
    (item: SlashMenuItem) => {
      setMenu(null)
      onPick(item)
    },
    [onPick]
  )

  const runDropdownKeyAction = useCallback(
    (action: DropdownKeyAction) => {
      const count = matches.length
      const actions: Record<DropdownKeyAction, () => void> = {
        next: () => setHighlightedIndex(wrappedIndex(highlightedIndex + 1, count)),
        previous: () => setHighlightedIndex(wrappedIndex(highlightedIndex - 1, count)),
        select: () => selectCommand(matches[highlightedIndex].item),
        close: () => setMenu(null),
      }
      actions[action]()
    },
    [highlightedIndex, matches, selectCommand, setHighlightedIndex]
  )

  const handleDropdownKey = useCallback(
    (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
      if (!menu) return false
      const action = resolveDropdownKeyAction(event, matches.length > 0)
      if (!action) return false
      event.preventDefault()
      runDropdownKeyAction(action)
      return true
    },
    [matches.length, menu, runDropdownKeyAction]
  )

  return {
    showDropdown: menu !== null,
    query: menu?.query ?? '',
    matches: matches,
    highlightedIndex: highlightedIndex,
    highlightedItem: highlightedItem,
    setHighlightedIndex: setHighlightedIndex,
    updateDropdown: updateDropdown,
    selectCommand: selectCommand,
    handleDropdownKey: handleDropdownKey,
  }
}
