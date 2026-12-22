import type { ChatSnapshot } from '../../../../lib/ai-commands'
import type { LiveTurn } from '../../../../stores/ai-store/sessions'
import { makeChatSnapshot, makeRecordedResult } from '../../../helpers/ai-test-utils'

const CHECK_NAMING_BODY = '1. Read the columns.\n2. Flag plural names.'
const SLOW_QUERY_BODY = 'Run EXPLAIN ANALYZE.'

const CHECK_NAMING_RUN = {
  callId: 'call-skill-1',
  name: 'check-naming',
  scope: { scope: 'connection' as const, ownerLabel: 'Commerce' },
  content: CHECK_NAMING_BODY,
}

export const SKILL_CHAT: ChatSnapshot = makeChatSnapshot({
  chat: 'chat-skills',
  title: 'Skills',
  transcript: {
    exchanges: [
      {
        question: 'Use the /check-naming skill.',
        skill: CHECK_NAMING_RUN,
        turns: [{ kind: 'assistantText', text: 'Two naming problems.' }],
      },
      {
        question: 'Why is the revenue tab slow?',
        instructionsUpdate: { scopes: [{ scope: 'group', ownerLabel: 'Production' }] },
        turns: [
          {
            kind: 'toolRound',
            interimText: null,
            calls: [
              {
                callId: 'call-load-1',
                tool: 'load_skill',
                label: 'Production',
                target: 'group',
                arguments: { name: 'explain-slow-query' },
                canonicalKey: '{"name":"explain-slow-query"}',
              },
              {
                callId: 'call-load-2',
                tool: 'load_skill',
                arguments: { name: 'pii-scan' },
                canonicalKey: '{"name":"pii-scan"}',
              },
            ],
            results: [
              {
                callId: 'call-load-1',
                tool: 'load_skill',
                canonicalKey: '{"name":"explain-slow-query"}',
                status: 'completed',
                content: SLOW_QUERY_BODY,
                reference: null,
                completeness: 'complete',
                intact: true,
              },
              {
                callId: 'call-load-2',
                tool: 'load_skill',
                canonicalKey: '{"name":"pii-scan"}',
                status: 'failed',
                content: 'Status: failed.',
                message: 'The skill is no longer available.',
                reference: null,
                completeness: 'complete',
                intact: false,
              },
            ],
          },
          { kind: 'assistantText', text: 'created_at has no index.' },
        ],
      },
      {
        question: 'orders',
        skill: { ...CHECK_NAMING_RUN, callId: 'call-skill-2' },
        turns: [{ kind: 'assistantText', text: 'Checked orders.' }],
      },
    ],
  },
})

export const LIVE_SKILL_TURN: LiveTurn = {
  turnId: 'turn-skills',
  startedSequence: 1,
  question: 'order_items',
  skill: { ...CHECK_NAMING_RUN, callId: 'call-skill-3' },
  phase: null,
  entries: [
    {
      kind: 'tool',
      round: 1,
      call: {
        callId: 'call-load-3',
        tool: 'load_skill',
        input: { name: 'explain-slow-query' },
        label: 'Production',
        target: 'group',
        state: 'completed',
        message: null,
        result: makeRecordedResult({ inlineText: SLOW_QUERY_BODY }),
      },
    },
  ],
}

export const SKILL_RUNNERS = ['you', 'assistant', 'you', 'you', 'assistant']

export const SKILL_BUBBLES = ['/check-naming', '/check-namingorders', '/check-namingorder_items']

export const INSTRUCTIONS_MARKER_TEXT =
  'Instructions updatedGroup: ProductionApplies from this message on.'

export const OPEN_SKILL_BODIES = [CHECK_NAMING_BODY, CHECK_NAMING_BODY, CHECK_NAMING_BODY]

export const ASSISTANT_SKILL_BODY = SLOW_QUERY_BODY

export const FAILED_SKILL_EVIDENCE =
  'Loaded skill /pii-scan · failed: The skill is no longer available.'
