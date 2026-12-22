import type {
  ApprovalSnapshot,
  OperationSnapshot,
  OperationState,
} from '../../../../lib/ai-commands'
import type {
  ChatOutcome,
  FinishedOperation,
  LiveEntry,
  LiveTurn,
} from '../../../../stores/ai-store/sessions'
import {
  makeApprovalSnapshot,
  makeCallIdentity,
  makeOperationMetrics,
  makeOperationSnapshot,
} from '../../../helpers/ai-test-utils'
import { REMOTE_RUNNING_OPERATION } from '../assistant.fixtures'

export const DOCK_CONNECTION = 'conn-1'
export const DOCK_CHAT = 'chat-1'
const DOCK_TURN = 'turn-1'

export type ReadName = 'deliveries' | 'carriers' | 'addresses'

function readTarget(name: ReadName): string {
  return `\`shop\`.\`${name}\``
}

export function readApproval(name: ReadName): ApprovalSnapshot {
  const base = makeApprovalSnapshot().request
  return makeApprovalSnapshot({
    approvalId: `approval-${name}`,
    request: { ...base, identity: makeCallIdentity({ call: name }), target: readTarget(name) },
  })
}

export function readOperation(name: ReadName, state: OperationState): OperationSnapshot {
  const base = makeOperationSnapshot()
  return {
    ...base,
    operationId: `op-${name}`,
    identity: makeCallIdentity({ call: name }),
    details: { ...base.details, target: readTarget(name) },
    state: state,
  }
}

export function finishedRead(name: ReadName): FinishedOperation {
  return {
    operation: readOperation(name, { state: 'running' }),
    terminal: { terminal: 'completed' },
    metrics: makeOperationMetrics(),
  }
}

function readCall(name: ReadName, round: number): LiveEntry {
  return {
    kind: 'tool',
    round: round,
    call: {
      callId: name,
      tool: 'read_data',
      input: null,
      label: null,
      target: null,
      state: 'running',
      message: null,
      result: null,
    },
  }
}

export const THREE_READS_TURN: LiveTurn = {
  turnId: DOCK_TURN,
  question: 'Why do deliveries fail?',
  startedSequence: 1,
  phase: null,
  entries: [readCall('deliveries', 1), readCall('carriers', 1), readCall('addresses', 1)],
}

export const TWO_ROUNDS_TURN: LiveTurn = {
  ...THREE_READS_TURN,
  entries: [readCall('deliveries', 1), readCall('carriers', 2), readCall('addresses', 2)],
}

const REMOTE_IDENTITY = makeCallIdentity({ call: 'remote' })

export function remoteOperation(state: OperationState): OperationSnapshot {
  return { ...REMOTE_RUNNING_OPERATION, identity: REMOTE_IDENTITY, state: state }
}

export const STOP_FAILED = {
  state: 'stopFailed',
  message: 'The server did not confirm the stop',
} as const satisfies OperationState

export function outcomeOf(outcome: ChatOutcome['outcome'], error: string | null): ChatOutcome {
  return {
    outcome: outcome,
    roundLimit: 12,
    error: error,
    question: 'Why do deliveries fail?',
    skill: null,
  }
}

export const OUTCOME_NOTICES = [
  {
    outcome: outcomeOf('stopped', null),
    text: 'You stopped this answer',
    actions: ['Ask again'],
    announcement: '',
  },
  {
    outcome: outcomeOf('failed', 'Connection refused'),
    text: 'The assistant could not answerConnection refused',
    actions: ['Ask again', 'AI settings'],
    announcement: 'The assistant could not answer. Connection refused',
  },
  {
    outcome: outcomeOf('setupRequired', null),
    text: 'The assistant cannot use this modelChoose another chat model in AI settings.',
    actions: ['AI settings', 'Ask again'],
    announcement: 'The assistant cannot use this model. Choose another chat model in AI settings.',
  },
  {
    outcome: outcomeOf('roundLimit', null),
    text:
      'The assistant used all 12 steps' +
      'It stopped before it could finish. Continue sends a follow-up in this chat.',
    actions: ['Continue', 'AI settings'],
    announcement:
      'The assistant used all 12 steps. ' +
      'It stopped before it could finish. Continue sends a follow-up in this chat.',
  },
  {
    outcome: outcomeOf('evidenceExhausted', null),
    text:
      'The assistant ran out of room for more evidence' + 'Ask again, or ask a narrower question.',
    actions: ['Ask again'],
    announcement:
      'The assistant ran out of room for more evidence. Ask again, or ask a narrower question.',
  },
]
