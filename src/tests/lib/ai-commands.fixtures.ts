import type { AiChatParams } from '../../lib/ai-commands'

const OLLAMA_ENDPOINT = 'http://localhost:11434/v1'

export const FULL_AI_CHAT_PARAMS: AiChatParams = {
  messages: [
    { role: 'system', content: 'You are a SQL assistant.' },
    { role: 'user', content: 'Show me all users' },
  ],
  endpoint: OLLAMA_ENDPOINT,
  model: 'llama3',
  temperature: 0.5,
  maxTokens: 1024,
  streamId: 'stream-123',
  previousResponseId: 'resp_prev',
  preferResponsesApi: true,
}

export const MINIMAL_AI_CHAT_PARAMS: AiChatParams = {
  messages: [{ role: 'user', content: 'Hello' }],
  endpoint: OLLAMA_ENDPOINT,
  model: 'llama3',
  temperature: 0.3,
  maxTokens: 256,
  streamId: 'stream-defaults',
}
