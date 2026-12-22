const STREAM_SENTENCE = 'Checking the delivery status and the reason for each failure. '
const STREAM_BATCH = STREAM_SENTENCE.repeat(40)

export const STREAM_STAGES = {
  initial: STREAM_BATCH,
  growing: STREAM_BATCH.repeat(2),
  paused: STREAM_BATCH.repeat(3),
  resumed: STREAM_BATCH.repeat(4),
}

export function streamingAnswer(chatId: string, text: string) {
  return {
    liveTurns: {
      [chatId]: {
        turnId: 'streaming-answer',
        startedSequence: 1,
        question: AI_ASSISTANT_E2E.question,
        phase: null,
        entries: [{ kind: 'text', round: 1, text: text }],
      },
    },
  }
}

export function contextChanged(session: string, chatId: string) {
  return {
    sequence: 1,
    session: session,
    chat: chatId,
    turn: 'streaming-answer',
    payload: {
      kind: 'contextChanged',
      context: {
        usage: {
          inputTokens: 16_384,
          summaryPointTokens: 28_672,
          replyReserveTokens: 4_096,
          contextWindowTokens: 32_768,
          estimated: false,
        },
        compaction: null,
      },
    },
  }
}

export const AI_ASSISTANT_E2E = {
  question: 'Why are our deliveries failing?',
  readQuestion: 'Count failures by reason.',
  panelName: 'AI assistant · Commerce',
  inspectedEvidence: 'Inspected shop.deliveries',
  schemaOnlySummary: '1 step · no data read',
  groupedSteps: '4 steps · 1 query, 3 rows · 0.4 s',
  rejectedGroupedSteps: '4 steps · no data read',
  readRow: 'Read shop.deliveries, 3 rows · 0.4 s',
  rejectedReadRow: 'Read shop.deliveries rejected',
  answerFragment: 'This query filters for active users',
  errorFragment: 'Connection refused',
  decisionTitle: 'Run this read on shop.deliveries?',
  thinkingFragment: 'Checking which tables describe deliveries...',
  boundValue: 'failed',
  readAnswerFragment: '64% of failures',
  runningLabel: '1 running',
  runningRead: 'Reading shop.deliveries',
  stopFailedLabel: 'Stop failed',
  emptyActivityLabel: 'No assistant work is waiting or running.',
  stoppedEvidence: 'Read shop.deliveries stopped',
  documentEvidence: 'Used handbook_read_document',
  remoteStop: 'Stop tool: search_documents on Operations handbook',
  remoteStoppedEvidence: 'Used search_documents on Operations handbook stopped',
  remoteRevealAfterMs: 1000,
  narrowViewport: { width: 900, height: 800 },
  draft: 'Keep this draft',
  serverName: 'Operations handbook',
  signInError: 'The MCP authorization request was denied.',
  readsOffLabel: 'Reads off',
  askFirstOption: 'Ask before each read',
  askFirstLabel: 'Ask first',
  autoReadOption: 'Read without asking',
  autoReadLabel: 'Auto-read',
  waitingForApproval: 'Paused for your decision',
  extensionHeading: 'Give this read up to 5 min?',
  extensionAccept: 'Allow 5 min once: shop.deliveries',
  timedOutReadRow: 'Read shop.deliveries timed out',
  extendedReadRow: 'Read shop.deliveries 3 rows · 74 s of 5 min',
  twoChats: 2,
  contextName: 'Context window usage, 48% of summary point',
  changedContextName: 'Context window usage, 57% of summary point',
  contextPanel:
    'Context window48%Last input13,800 tokensSummary starts at28,672 tokens' +
    'Reserved for the replyMaximum reply length, including thinking4,096 tokens' +
    'Window size32,768 tokensReported by the model.Window size is set in AI settings.',
}

export const AI_SKILLS_E2E = {
  menuQuery: '/check',
  skillArguments: 'orders',
  chip: '/check-naming',
  userBubble: '/check-namingorders',
  ranSkill: 'Ran skill /check-naming',
  skillBody: 'Reply with a table: object, problem, suggested name.',
}
