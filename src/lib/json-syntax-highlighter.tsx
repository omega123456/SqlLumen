import type { ReactNode } from 'react'

type JsonTokenKind = 'key' | 'string' | 'number' | 'boolean' | 'null' | 'punctuation'

type JsonTokenClassNameMap = Partial<Record<JsonTokenKind, string>>

interface JsonToken {
  text: string
  reactKey: string
  kind: JsonTokenKind
}

const JSON_BOOLEAN_TOKENS: ReadonlySet<string> = new Set(['true', 'false'])
const JSON_PUNCTUATION_PATTERN = /^[{}[\]:,]$/
const JSON_NUMBER_PATTERN = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/

function valueTokenKind(token: string): JsonTokenKind {
  if (JSON_BOOLEAN_TOKENS.has(token)) return 'boolean'
  if (token === 'null') return 'null'
  if (JSON_PUNCTUATION_PATTERN.test(token)) return 'punctuation'
  if (JSON_NUMBER_PATTERN.test(token)) return 'number'
  return 'string'
}

export class JsonSyntaxHighlighter {
  private static readonly TOKEN_REGEX =
    /("(?:[^"\\]|\\.)*")(?=\s*:)|("(?:[^"\\]|\\.)*")|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|\b(?:true|false|null)\b|[{}[\]:,]/g

  private static renderToken(token: JsonToken, classNames: JsonTokenClassNameMap): ReactNode {
    return (
      <span key={token.reactKey} className={classNames[token.kind]} data-token={token.kind}>
        {token.text}
      </span>
    )
  }

  static highlightJson(json: string, classNames: JsonTokenClassNameMap = {}): ReactNode[] {
    const nodes: ReactNode[] = []
    let lastIndex = 0
    let matchIndex = 0

    for (const match of json.matchAll(JsonSyntaxHighlighter.TOKEN_REGEX)) {
      const index = match.index ?? 0
      const token = match[0]
      const keyToken = match[1]

      if (index > lastIndex) {
        nodes.push(json.slice(lastIndex, index))
      }

      const reactKey = `token-${matchIndex}`
      const tokenNode = keyToken
        ? JsonSyntaxHighlighter.renderToken(
            { text: keyToken, reactKey: reactKey, kind: 'key' },
            classNames
          )
        : JsonSyntaxHighlighter.renderToken(
            { text: token, reactKey: reactKey, kind: valueTokenKind(token) },
            classNames
          )
      nodes.push(tokenNode)

      lastIndex = index + token.length
      matchIndex += 1
    }

    if (lastIndex < json.length) {
      nodes.push(json.slice(lastIndex))
    }

    return nodes
  }
}
