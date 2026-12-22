import type { LiveTurn } from '../../../../stores/ai-store/sessions'
import { LIVE_GROUP, NEXT_CALL, liveCall } from './AiChatMessages.steps.fixtures'

const LONG_RUN_LENGTH = 9
export const EARLIER_STEPS = 'Show 5 earlier steps'
export const LONG_LIVE_RUN: LiveTurn = {
  ...LIVE_GROUP,
  entries: Array.from({ length: LONG_RUN_LENGTH }, (_, index) =>
    liveCall({ ...NEXT_CALL, callId: `step-long-${index}` }, 'completed')
  ),
}
export const LONG_RUN_ROWS = Array.from(
  { length: LONG_RUN_LENGTH },
  () => 'Inspected shop.deliveries'
)
export const LATEST_LONG_RUN_ROWS = LONG_RUN_ROWS.slice(-4)
