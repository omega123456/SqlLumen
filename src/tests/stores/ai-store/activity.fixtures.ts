import type { ActivityFeedStatus } from '../../../stores/ai-store/activity-sections'
import type { OperationStop } from '../../../stores/ai-store/activity'
import { CALL_1, OP_1 } from './store.fixtures'

export const OP_1_STOP: OperationStop = { operationId: OP_1, call: CALL_1 }

export const LOADED_FEED: ActivityFeedStatus = { loaded: true, error: null, rowErrors: {} }

export const FEED_WITH_STOP_ERROR: ActivityFeedStatus = {
  loaded: true,
  error: null,
  rowErrors: { [CALL_1]: 'Stop RPC failed' },
}

export const FEED_WITH_LOAD_ERROR: ActivityFeedStatus = {
  loaded: true,
  error: 'Load failed',
  rowErrors: {},
}

export const STALE_APPROVAL_ROW_ERRORS: Record<string, string> = { [CALL_1]: 'Stale approval' }
