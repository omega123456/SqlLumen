import type { OperationSnapshot } from '../../../lib/ai-commands'
import type { ActivityCounts, ActivitySource } from '../../../stores/ai-store/activity-sections'
import {
  APPROVAL_1_SNAPSHOT,
  APPROVAL_B_SNAPSHOT,
  CONN_A,
  OPERATION_1_SNAPSHOT,
  OPERATION_B_SNAPSHOT,
  SESSION_A_SNAPSHOT,
  SESSION_B_SNAPSHOT,
} from './store.fixtures'

function operationOnConnectionA(operationId: string, state: OperationSnapshot['state']) {
  return {
    ...OPERATION_1_SNAPSHOT,
    operationId: operationId,
    identity: { ...OPERATION_1_SNAPSHOT.identity, chat: 'chat-2', call: `call-${operationId}` },
    state: state,
  }
}

const AWAITING_OPERATION: OperationSnapshot = {
  ...OPERATION_1_SNAPSHOT,
  state: { state: 'awaitingApproval' },
}

const RUNNING_OPERATION = operationOnConnectionA('op-running', { state: 'running' })
const STOPPING_OPERATION = operationOnConnectionA('op-stopping', { state: 'stopping' })
const STOP_FAILED_OPERATION = operationOnConnectionA('op-stop-failed', {
  state: 'stopFailed',
  message: 'Control checkout timed out',
})
const UNANSWERABLE_OPERATION = operationOnConnectionA('op-waiting', { state: 'awaitingApproval' })

const UNKNOWN_CHAT_OPERATION: OperationSnapshot = {
  ...RUNNING_OPERATION,
  operationId: 'op-unknown',
  identity: {
    ...RUNNING_OPERATION.identity,
    connectionId: 'conn-gone',
    chat: 'chat-gone',
    call: 'call-unknown',
  },
}

export const MIXED_ACTIVITY_SOURCE: ActivitySource = {
  connections: {
    [CONN_A]: { snapshot: SESSION_A_SNAPSHOT, selectedChatId: null, appliedThrough: 4 },
  },
  directory: [
    {
      session: SESSION_B_SNAPSHOT.session,
      info: SESSION_B_SNAPSHOT.info,
      chats: [{ chat: 'chat-b1', title: 'Billing latency', activeTurn: null }],
    },
  ],
  approvals: {
    [APPROVAL_1_SNAPSHOT.approvalId]: APPROVAL_1_SNAPSHOT,
    [APPROVAL_B_SNAPSHOT.approvalId]: APPROVAL_B_SNAPSHOT,
  },
  operations: {
    [AWAITING_OPERATION.operationId]: AWAITING_OPERATION,
    [OPERATION_B_SNAPSHOT.operationId]: OPERATION_B_SNAPSHOT,
    [RUNNING_OPERATION.operationId]: RUNNING_OPERATION,
    [STOPPING_OPERATION.operationId]: STOPPING_OPERATION,
    [STOP_FAILED_OPERATION.operationId]: STOP_FAILED_OPERATION,
    [UNANSWERABLE_OPERATION.operationId]: UNANSWERABLE_OPERATION,
    [UNKNOWN_CHAT_OPERATION.operationId]: UNKNOWN_CHAT_OPERATION,
  },
  operationsSince: {
    [AWAITING_OPERATION.operationId]: { state: 'awaitingApproval', since: 5_000 },
    [OPERATION_B_SNAPSHOT.operationId]: { state: 'queued', since: 4_000 },
    [RUNNING_OPERATION.operationId]: { state: 'running', since: 1_000 },
    [STOPPING_OPERATION.operationId]: { state: 'stopping', since: 3_000 },
    [STOP_FAILED_OPERATION.operationId]: { state: 'stopFailed', since: 2_000 },
  },
}

export const SINGLE_CONNECTION_SOURCE: ActivitySource = {
  ...MIXED_ACTIVITY_SOURCE,
  approvals: {},
  operations: { [RUNNING_OPERATION.operationId]: RUNNING_OPERATION },
}

export const EXPECTED_NEEDS_YOU = [
  ['op-1', 'Failed deliveries', 'Commerce'],
  ['approval-2', 'Billing latency', 'Billing'],
]

export const EXPECTED_IN_PROGRESS = [
  ['op-running', 'Order volume', 'Commerce'],
  ['op-stop-failed', 'Order volume', 'Commerce'],
  ['op-stopping', 'Order volume', 'Commerce'],
  ['op-2', 'Billing latency', 'Billing'],
  ['op-unknown', '', 'conn-gone'],
]

export const EXPECTED_MIXED_COUNTS: ActivityCounts = {
  needsApproval: 2,
  stopFailed: 1,
  running: 3,
  queued: 1,
}
