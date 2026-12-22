import type { Exchange } from '../../../../types/assistant'

export const CUT_OFF_EXCHANGES: Exchange[] = [
  {
    question: 'Compare every carrier',
    turns: [{ kind: 'assistantText', thinking: 'Weighing the carriers.', text: '' }],
  },
  {
    question: 'Continue from where you stopped.',
    turns: [{ kind: 'assistantText', text: '' }],
  },
]
