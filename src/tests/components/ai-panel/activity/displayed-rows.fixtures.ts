import type { ActivityItem } from '../../../../stores/ai-store/activity-sections'

function item(key: string): ActivityItem {
  return {
    key: key,
    call: `call-${key}`,
    chatId: 'chat-1',
    chatTitle: 'Failed deliveries',
    connectionId: 'conn-a',
    connectionLabel: 'Commerce',
    operation: null,
    approval: null,
    stateSince: null,
  }
}

export const FIRST = item('first')
export const SECOND = item('second')
export const THIRD = item('third')
export const NEWCOMER = item('newcomer')

export const FROZEN_WITH_NEWCOMER = [
  ['first', false],
  ['second', true],
  ['third', false],
  ['newcomer', false],
]

export const RESORTED_WITH_LEAVING = [
  ['third', false],
  ['second', true],
  ['first', false],
]

export const AFTER_FADE = [
  ['third', false],
  ['first', false],
]
