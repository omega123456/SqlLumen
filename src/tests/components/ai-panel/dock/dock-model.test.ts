import { describe, expect, it } from 'vitest'
import {
  decisionBatch,
  dockView,
  runningWork,
  type DockContents,
  type DockTurn,
  type LiveToolEntry,
} from '../../../../components/ai-panel/dock/dock-model'
import type { ChatOperations } from '../../../../components/ai-panel/chat-timeline-reviews'
import type { LiveTurn } from '../../../../stores/ai-store/sessions'
import {
  finishedRead,
  outcomeOf,
  readApproval,
  readOperation,
  remoteOperation,
  THREE_READS_TURN,
  TWO_ROUNDS_TURN,
} from './dock.fixtures'

function dockTurn({ turnId, entries }: LiveTurn): DockTurn {
  const toolCalls = entries.filter((entry): entry is LiveToolEntry => entry.kind === 'tool')
  return { turnId: turnId, toolCalls: toolCalls }
}

const OPERATIONS: ChatOperations = {
  approvals: [readApproval('addresses')],
  operations: [
    readOperation('carriers', { state: 'running' }),
    readOperation('addresses', { state: 'awaitingApproval' }),
    remoteOperation({ state: 'running' }),
  ],
  operationsSince: {},
  finishedOperations: [finishedRead('deliveries')],
}

function batchTargets(turn: LiveTurn | null): (string | undefined)[] {
  const batch = decisionBatch({ operations: OPERATIONS, turn: turn && dockTurn(turn) })
  return batch.map((review) => review.operation?.identity.call)
}

describe('dock model', () => {
  it('lists every read of the round that waits, in call order, and only waiting reads without a live turn', () => {
    expect(batchTargets(THREE_READS_TURN)).toEqual(['deliveries', 'carriers', 'addresses'])
    expect(batchTargets(TWO_ROUNDS_TURN)).toEqual(['carriers', 'addresses'])
    expect(batchTargets(null)).toEqual(['addresses'])
    expect(decisionBatch({ operations: { ...OPERATIONS, approvals: [] }, turn: null })).toEqual([])
  })

  it('shows decisions, then running work, connection errors and outcomes, each with its edge', () => {
    const contents: DockContents = {
      decisions: decisionBatch({ operations: OPERATIONS, turn: null }),
      work: runningWork(OPERATIONS),
      connectionError: 'Network dropped',
      outcome: outcomeOf('roundLimit', null),
    }
    expect(dockView(contents)).toMatchObject({ kind: 'decisions', edge: 'attention' })

    const undecided = { ...contents, decisions: [] }
    expect(dockView(undecided)).toMatchObject({
      kind: 'work',
      edge: 'progress',
      work: [{ kind: 'read' }, { kind: 'tool' }],
    })
    const [, tool] = contents.work
    expect(dockView({ ...undecided, work: [tool] })).toMatchObject({ edge: 'hairline' })

    const idleWork = { ...undecided, work: [] }
    expect(dockView(idleWork)).toMatchObject({ kind: 'connectionError', edge: 'error' })
    const settled = { ...idleWork, connectionError: null }
    expect(dockView(settled)).toMatchObject({ kind: 'outcome', edge: 'warning' })
    expect(dockView({ ...settled, outcome: outcomeOf('answered', null) }).kind).toBe('idle')
  })
})
