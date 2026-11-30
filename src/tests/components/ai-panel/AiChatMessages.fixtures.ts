import type { AiMessage } from '../../../stores/ai-store'

export const PROMPT_ONLY_TRANSCRIPT_MESSAGES: AiMessage[] = [
  {
    id: 'm1',
    role: 'system',
    content: 'Base system prompt',
    timestamp: 1,
  },
  {
    id: 'm2',
    role: 'user',
    kind: 'schema-context',
    content: 'Database schema:\nCREATE TABLE ...',
    timestamp: 2,
  },
  {
    id: 'm2b',
    role: 'user',
    kind: 'attached-context',
    content: 'Attached SQL snippet',
    timestamp: 2.5,
  },
  {
    id: 'm3',
    role: 'user',
    content: 'Hello AI',
    timestamp: 3,
  },
]

export const ORDERED_CONVERSATION_MESSAGES: AiMessage[] = [
  { id: 'm1', role: 'user', content: 'Question 1', timestamp: 1 },
  { id: 'm2', role: 'assistant', content: 'Answer 1', timestamp: 2 },
  { id: 'm3', role: 'user', content: 'Question 2', timestamp: 3 },
]

export const MEMORY_CONTEXT_TRANSCRIPT_MESSAGES: AiMessage[] = [
  {
    id: 'm1',
    role: 'system',
    content: 'Base system prompt',
    timestamp: 1,
  },
  {
    id: 'm2',
    role: 'user',
    kind: 'memory-context',
    content: '## User Notes (from memory)\n- Secret memory content',
    timestamp: 2,
    memoryIds: ['connection-1'],
  },
  {
    id: 'm3',
    role: 'user',
    content: 'Hello AI',
    timestamp: 3,
  },
]

export const STREAMING_CONVERSATION_MESSAGES: AiMessage[] = [
  { id: 'm1', role: 'user', content: 'Hello', timestamp: 1 },
  { id: 'm2', role: 'assistant', content: 'Thinking...', timestamp: 2 },
]
