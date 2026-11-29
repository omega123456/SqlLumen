import { describe, expect, it } from 'vitest'
import { encodeSemanticTokens } from '../../../../components/query-editor/semantic-highlighting/semantic-token-encoding'
import { DELTA_ENCODED_TOKENS, UNORDERED_SPANS } from './semantic-token-encoding.expected'

describe('encodeSemanticTokens', () => {
  it('delta-encodes spans in document order', () => {
    const data = encodeSemanticTokens(UNORDERED_SPANS)

    expect(Array.from(data)).toEqual(DELTA_ENCODED_TOKENS)
  })
})
