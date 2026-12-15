const OPENING_FENCE_PATTERN = /^ {0,3}(`{3,}|~{3,})(.*)$/
const CLOSING_FENCE_SUFFIX = /^[ \t]*$/

interface FenceState {
  marker: string
  length: number
}

function matchOpeningFence(line: string): FenceState | null {
  const match = OPENING_FENCE_PATTERN.exec(line)
  if (!match) return null
  const sequence = match[1]
  const infoString = match[2]
  const marker = sequence[0]
  const isInvalidBacktickFence = marker === '`' && infoString.includes('`')
  if (isInvalidBacktickFence) return null
  return { marker: marker, length: sequence.length }
}

function isClosingFence(line: string, fence: FenceState): boolean {
  const trimmedLeading = line.replace(/^ {0,3}/, '')
  let count = 0
  while (trimmedLeading[count] === fence.marker) {
    count += 1
  }
  const hasEnoughMarkers = count >= fence.length
  if (!hasEnoughMarkers) return false
  return CLOSING_FENCE_SUFFIX.test(trimmedLeading.slice(count))
}

function nextFenceState(line: string, current: FenceState | null): FenceState | null {
  if (current === null) return matchOpeningFence(line)
  if (isClosingFence(line, current)) return null
  return current
}

function flushCurrentBlock(blocks: string[], currentLines: string[]): string[] {
  if (currentLines.length === 0) return currentLines
  blocks.push(currentLines.join('\n'))
  return []
}

export function splitStreamingMarkdownBlocks(content: string): string[] {
  if (content === '') return []
  const lines = content.split('\n')
  const blocks: string[] = []
  let currentLines: string[] = []
  let activeFence: FenceState | null = null

  for (const line of lines) {
    activeFence = nextFenceState(line, activeFence)
    const isBlankOutsideFence = activeFence === null && line.trim() === ''
    if (isBlankOutsideFence) {
      currentLines = flushCurrentBlock(blocks, currentLines)
      continue
    }
    currentLines.push(line)
  }

  flushCurrentBlock(blocks, currentLines)
  return blocks
}
