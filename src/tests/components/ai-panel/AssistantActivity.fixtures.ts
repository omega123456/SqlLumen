import type {
  ActivitySnapshot,
  OperationSnapshot,
  OperationState,
  SessionDirectoryEntry,
} from '../../../lib/ai-commands'
import {
  ACTIVITY_FEED,
  EXTENSION_APPROVAL,
  LONG_READ_LIMIT_SECONDS,
  RUNNING_OPERATION,
  TEST_CONN,
  TEST_CONN_TWO,
} from './assistant.fixtures'

export const FROZEN_NOW = new Date('2026-12-15T10:00:00Z').getTime()

interface OperationSpec {
  id: string
  state: OperationState
  connectionId?: string
}

function operation({ id, state, connectionId = TEST_CONN }: OperationSpec): OperationSnapshot {
  return {
    ...RUNNING_OPERATION,
    operationId: id,
    identity: {
      ...RUNNING_OPERATION.identity,
      connectionId: connectionId,
      session: `session-${connectionId}`,
      call: `call-${id}`,
    },
    state: state,
  }
}

const REMOTE_OPERATION: OperationSnapshot = {
  ...operation({ id: 'op-remote', state: { state: 'running' } }),
  details: {
    kind: 'remoteCall',
    label: 'codemap_trace',
    target: null,
    statement: null,
    boundValues: [],
    timeLimitSeconds: null,
  },
}

const LONG_RUNNING_OPERATION = {
  ...operation({ id: 'op-long', state: { state: 'running' } }),
  details: { ...RUNNING_OPERATION.details, timeLimitSeconds: LONG_READ_LIMIT_SECONDS },
}

export const PROGRESS_OPERATIONS: OperationSnapshot[] = [
  operation({ id: 'op-near', state: { state: 'running' } }),
  operation({
    id: 'op-stop-failed',
    state: { state: 'stopFailed', message: 'Control checkout timed out' },
  }),
  operation({ id: 'op-stopping', state: { state: 'stopping' } }),
  operation({ id: 'op-next', state: { state: 'queued', position: 1 } }),
  operation({
    id: 'op-later',
    state: { state: 'queued', position: 2 },
    connectionId: TEST_CONN_TWO,
  }),
  LONG_RUNNING_OPERATION,
  REMOTE_OPERATION,
]

export const PROGRESS_STARTED_SECONDS_AGO: Record<string, number> = {
  'op-near': 50,
  'op-stop-failed': 40,
  'op-stopping': 30,
  'op-next': 20,
  'op-later': 10,
  'op-long': 7,
  'op-remote': 5,
}

export const TWO_CONNECTION_DIRECTORY: SessionDirectoryEntry[] = [
  ...ACTIVITY_FEED.sessions,
  {
    session: `session-${TEST_CONN_TWO}`,
    info: { connectionId: TEST_CONN_TWO, profileId: 'prof-2', label: 'Staging' },
    chats: [],
  },
]

export const EXPECTED_PROGRESS_STATUSES = [
  '0:50 · times out in 0:10',
  'Stop failed · Control checkout timed out',
  'Stopping…',
  'Queued · next up',
  'Queued · position 2',
  '0:07 · times out in 4:53',
  '0:05',
]

export const EXPECTED_STOP_LABELS = [
  'Stop',
  'Try again',
  'Stopping…',
  'Cancel',
  'Cancel',
  'Stop',
  'Stop',
]

export const EXPECTED_DEADLINE_BARS = [
  { near: 'true', value: '83' },
  { near: 'false', value: '2' },
]

export const EXPECTED_CONNECTION_LABEL = 'Staging ·'

export const NEAR_DEADLINE_OPERATION_ID = 'op-near'

export const EMPTY_FEED: ActivitySnapshot = {
  ...ACTIVITY_FEED,
  pendingApprovals: [],
  operations: [],
}

const MULTI_LINE_STATEMENT =
  'SELECT `reason`, COUNT(*)\nFROM `shop`.`deliveries`\nWHERE `status` = ?\nGROUP BY `reason`\nLIMIT 100'

export const COLLAPSED_STATEMENT =
  'SELECT `reason`, COUNT(*)\nFROM `shop`.`deliveries`\nWHERE `status` = ? …'

const MULTI_LINE_APPROVAL = {
  ...EXTENSION_APPROVAL,
  request: { ...EXTENSION_APPROVAL.request, statement: MULTI_LINE_STATEMENT },
}

export const APPROVAL_ONLY_FEED: ActivitySnapshot = {
  ...ACTIVITY_FEED,
  pendingApprovals: [MULTI_LINE_APPROVAL],
  operations: [],
}

export const EXPECTED_TICKED_STATUS = '0:51 · times out in 0:09'
export const RESIZED_VIEWPORT_WIDTH = 900
export const EXPECTED_RIGHT_INSET = '900px'

export const RUNNING_ONLY_FEED: ActivitySnapshot = {
  ...ACTIVITY_FEED,
  pendingApprovals: [],
}

export const EXPECTED_LIMITS = EXTENSION_APPROVAL.request.limits
export const EXPECTED_BOUND_VALUES = '1. string failed'
export const EXPECTED_APPROVE_PAYLOAD = [
  {
    approvalId: 'approval-review',
    session: 'session-conn-1',
    chat: 'chat-1',
    fingerprint: ACTIVITY_FEED.pendingApprovals[0].fingerprint,
    decision: 'approve',
  },
]

export const OLDEST_FIRST_ORDER = ['Stop', 'Try again']
export const RESTARTED_READ_LAST_ORDER = ['Try again', 'Stop']
export const ALL_ROWS_LEAVING = ['true', 'true']
