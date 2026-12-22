import type { SettledOutcome, VisibleOutcome } from './dock-model'

export type OutcomeAction = 'retry' | 'settings' | 'continue'

interface OutcomeWording {
  title: (outcome: SettledOutcome) => string
  text: string
  actions: [OutcomeAction, ...OutcomeAction[]]
}

export interface OutcomeNoticeContent {
  title: string
  text: string
  actions: OutcomeAction[]
}

const OUTCOME_WORDINGS: Record<VisibleOutcome, OutcomeWording> = {
  stopped: {
    title: () => 'You stopped this answer',
    text: '',
    actions: ['retry'],
  },
  failed: {
    title: () => 'The assistant could not answer',
    text: 'The model returned no answer.',
    actions: ['retry', 'settings'],
  },
  setupRequired: {
    title: () => 'The assistant cannot use this model',
    text: 'Choose another chat model in AI settings.',
    actions: ['settings', 'retry'],
  },
  roundLimit: {
    title: ({ roundLimit }) => `The assistant used all ${roundLimit} steps`,
    text: 'It stopped before it could finish. Continue sends a follow-up in this chat.',
    actions: ['continue', 'settings'],
  },
  evidenceExhausted: {
    title: () => 'The assistant ran out of room for more evidence',
    text: 'Ask again, or ask a narrower question.',
    actions: ['retry'],
  },
  outputLimit: {
    title: () => 'The answer was cut off',
    text: 'It reached the output limit of the model. Continue resumes from where it stopped.',
    actions: ['continue'],
  },
}

export function outcomeNotice(outcome: SettledOutcome): OutcomeNoticeContent {
  const { title, text, actions } = OUTCOME_WORDINGS[outcome.outcome]
  return { title: title(outcome), text: outcome.error ?? text, actions: actions }
}
