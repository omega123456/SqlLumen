import { describe, expect, it } from 'vitest'
import {
  activityCounts,
  activitySections,
  type ActivityItem,
} from '../../../stores/ai-store/activity-sections'
import {
  EXPECTED_IN_PROGRESS,
  EXPECTED_MIXED_COUNTS,
  EXPECTED_NEEDS_YOU,
  MIXED_ACTIVITY_SOURCE,
  SINGLE_CONNECTION_SOURCE,
} from './activity-sections.fixtures'

function describeItem(item: ActivityItem): string[] {
  return [item.key, item.chatTitle, item.connectionLabel]
}

describe('ai-store/activity-sections', () => {
  it('puts approvals under Needs you and other work under In progress, oldest first, with counts per state', () => {
    const sections = activitySections(MIXED_ACTIVITY_SOURCE)

    expect(sections.needsYou.map(describeItem)).toEqual(EXPECTED_NEEDS_YOU)
    expect(sections.inProgress.map(describeItem)).toEqual(EXPECTED_IN_PROGRESS)
    expect(sections.spansConnections).toBe(true)
    expect(activityCounts(sections)).toEqual(EXPECTED_MIXED_COUNTS)
  })

  it('does not label rows with a connection when all work is on one connection', () => {
    expect(activitySections(SINGLE_CONNECTION_SOURCE).spansConnections).toBe(false)
  })
})
