import { formatDistanceToNowStrict, parseISO } from 'date-fns'

export const NEVER_CONNECTED_LABEL = 'Never connected'

export function ageLabel(timestamp: string): string {
  return formatDistanceToNowStrict(parseISO(timestamp), { addSuffix: true })
}

export function lastConnectedLabel(lastConnectedAt: string | null): string {
  if (lastConnectedAt === null) return NEVER_CONNECTED_LABEL
  return ageLabel(lastConnectedAt)
}
