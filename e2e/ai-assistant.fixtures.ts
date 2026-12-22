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
  headerTitle: 'AI assistant · Commerce',
  inspectedEvidence: 'Inspected shop.deliveries',
  groupedSteps: '4 steps, 4 calls, 1 query: 1 completed',
  rejectedGroupedSteps: '4 steps, 4 calls, 1 query: 1 rejected',
  readRow: 'Read data · shop.deliveries · 3 rows · 0.4 s',
  rejectedReadRow: 'Read data · shop.deliveries · rejected',
  showReadSql: 'Show SQL for shop.deliveries',
  completedSqlHeading: 'Completed · 3 rows · 0.4 s',
  answerFragment: 'This query filters for active users',
  errorFragment: 'Connection refused',
  awaitingApproval: 'Awaiting approval',
  reasoningLabel: 'Reasoning',
  thinkingFragment: 'Checking which tables describe deliveries...',
  boundValue: 'failed',
  readAnswerFragment: '64% of failures',
  schemaOnlySummary: 'No database read',
  reviewedSummaries: ['Database reads: 1 successful', 'No successful database read (1 attempt)'],
  runningLabel: '1 running',
  stopFailedLabel: 'Stop failed',
  emptyActivityLabel: 'No assistant work is waiting or running.',
  stoppedEvidence: 'Read data · stopped',
  documentEvidence: 'Used handbook_read_document',
  remoteStop: 'Stop search_documents',
  remoteStoppedEvidence: 'Used search_documents on Operations handbook · stopped',
  remoteRevealAfterMs: 2000,
  narrowViewport: { width: 900, height: 800 },
  draft: 'Keep this draft',
  serverName: 'Operations handbook',
  signInError: 'The MCP authorization request was denied.',
  readsOffLabel: 'Reads off',
  askFirstOption: 'Ask before each read',
  askFirstLabel: 'Ask first',
  autoReadOption: 'Read without asking',
  autoReadLabel: 'Auto-read',
  waitingForApproval: 'Waiting for your approval',
  extensionHeading: 'Needs more time · up to 5 min',
  extensionAccept: 'Allow 5 min once',
  timedOutReadRow: 'Read data · shop.deliveries · timed out after 1 min',
  extendedReadRow: 'Read data · shop.deliveries · 3 rows · 74 s of 5 min',
  twoChats: 2,
  contextLabel: 'Context 48%',
  changedContextLabel: 'Context 57%',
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
