import { readFileSync } from 'node:fs'
import path from 'node:path'

const SRC = path.resolve(process.cwd(), 'src')
const THEME_HEADER = '@theme static'
const DECLARATION = /^\s*(--[a-z0-9-]+)\s*:\s*([\s\S]+?)\s*$/

export function readSourceFile(relativePath: string): string {
  return readFileSync(path.join(SRC, relativePath), 'utf8')
}

export function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

interface CssWalk {
  headers: string[]
  declarations: string[]
}

function findBlockEnd(css: string, openIndex: number): number {
  let depth = 0
  for (let index = openIndex; index < css.length; index += 1) {
    if (css[index] === '{') depth += 1
    if (css[index] === '}') depth -= 1
    if (depth === 0) return index
  }
  throw new Error('Unclosed CSS block')
}

class CssDepthWalker {
  readonly walk: CssWalk = { headers: [], declarations: [] }
  private currentDepth = 0
  private pending = ''
  private readonly walkedDepth: number
  private readonly boundaryHandlers: Partial<Record<string, () => void>> = {
    '{': () => this.openBlock(),
    '}': () => this.closeBlock(),
    ';': () => this.endDeclaration(),
  }

  constructor(walkedDepth: number) {
    this.walkedDepth = walkedDepth
  }

  consume(character: string): void {
    const boundaryHandler = this.boundaryHandlers[character]
    if (boundaryHandler) {
      boundaryHandler()
      return
    }
    this.appendCharacter(character)
  }

  private isAtWalkedDepth(): boolean {
    return this.currentDepth === this.walkedDepth
  }

  private openBlock(): void {
    if (this.isAtWalkedDepth()) {
      this.walk.headers.push(this.pending.trim())
    }
    this.currentDepth += 1
    this.pending = ''
  }

  private closeBlock(): void {
    this.currentDepth -= 1
    this.pending = ''
  }

  private endDeclaration(): void {
    if (!this.isAtWalkedDepth()) {
      return
    }
    this.walk.declarations.push(this.pending.trim())
    this.pending = ''
  }

  private appendCharacter(character: string): void {
    if (this.isAtWalkedDepth()) {
      this.pending += character
    }
  }
}

function walkCssAtDepth(css: string, depth: number): CssWalk {
  const walker = new CssDepthWalker(depth)
  for (const character of css) {
    walker.consume(character)
  }
  return walker.walk
}

export function topLevelStatements(css: string): string[] {
  const withoutComments = stripCssComments(css)
  const walk = walkCssAtDepth(withoutComments, 0)
  return [...walk.declarations, ...walk.headers].filter(Boolean)
}

function themeBlockBody(css: string): string {
  const headerIndex = css.indexOf(THEME_HEADER)
  const openIndex = css.indexOf('{', headerIndex)
  const closeIndex = findBlockEnd(css, openIndex)
  return css.slice(openIndex + 1, closeIndex)
}

export function readThemeTokens(): Record<string, string> {
  const body = themeBlockBody(stripCssComments(readSourceFile('index.css')))
  const tokens: Record<string, string> = {}
  for (const declaration of walkCssAtDepth(body, 0).declarations) {
    const match = DECLARATION.exec(declaration)
    if (match) tokens[match[1]] = match[2].replace(/\s+/g, ' ')
  }
  return tokens
}
