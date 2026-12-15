import type {
  AiSkill,
  AssistantScope,
  EffectiveSkill,
  EffectiveSkills,
  InstructionEntry,
  InstructionsPreview,
  SaveInstructionsRequest,
  SaveSkillRequest,
  StoredInstructions,
} from '../ai-instructions-commands'
import type { ScopeLabel } from '../ai-commands'
import { getStaticFixture } from '../../tests/playwright-fixtures'

const SCOPE_ORDER: AssistantScope[] = ['global', 'group', 'connection']
const BLOCK_PREAMBLE =
  'INSTRUCTIONS FROM THE USER\nThey apply in this order. When two conflict, follow the later one.'
const SECTION_SEPARATOR = '\n\n'
const TOKENS_PER_CHARACTER_NUMERATOR = 2
const TOKENS_PER_CHARACTER_DENOMINATOR = 7
const MOCK_TIMESTAMP = '2026-12-15T09:00:00.000000+00:00'
const GLOBAL_LABEL = 'Global'

interface MockInstructionsState {
  instructions: StoredInstructions[] | null
  skills: AiSkill[] | null
  nextId: number
}

const FIRST_MOCK_ID = 100

const state: MockInstructionsState = { instructions: null, skills: null, nextId: FIRST_MOCK_ID }

export function resetMockInstructions(): void {
  state.instructions = null
  state.skills = null
  state.nextId = FIRST_MOCK_ID
}

function storedInstructions(): StoredInstructions[] {
  state.instructions ??= [...getStaticFixture('aiInstructions')]
  return state.instructions
}

function storedSkills(): AiSkill[] {
  state.skills ??= [...getStaticFixture('aiSkills')]
  return state.skills
}

interface MockOwners {
  connectionId: string
  connectionName: string
  groupId: string | null
  groupName: string | null
}

function ownersOf(connectionId: string): MockOwners {
  const connection = getStaticFixture('savedConnections').find((item) => item.id === connectionId)
  const groupId = connection?.groupId ?? null
  const group = getStaticFixture('connectionGroups').find((item) => item.id === groupId)
  return {
    connectionId: connectionId,
    connectionName: connection?.name ?? connectionId,
    groupId: group ? group.id : null,
    groupName: group ? group.name : null,
  }
}

function ownerIdFor(owners: MockOwners, scope: AssistantScope): string | null | undefined {
  if (scope === 'global') return null
  if (scope === 'group') return owners.groupId ?? undefined
  return owners.connectionId
}

function ownerLabelFor(owners: MockOwners, scope: AssistantScope): string {
  if (scope === 'global') return GLOBAL_LABEL
  if (scope === 'group') return owners.groupName ?? ''
  return owners.connectionName
}

interface Owned {
  scope: AssistantScope
  groupId: string | null
  connectionId: string | null
}

function ownedBy(record: Owned, owners: MockOwners): boolean {
  const expected = ownerIdFor(owners, record.scope)
  if (expected === undefined) return false
  return (record.groupId ?? record.connectionId) === expected
}

function sectionHeading(entry: InstructionEntry): string {
  if (entry.scope === 'global') return '[Global]'
  if (entry.scope === 'group') return `[Group: ${entry.ownerLabel}]`
  return `[Connection: ${entry.ownerLabel}]`
}

function estimateTokens(text: string): number {
  return Math.ceil(
    (text.length * TOKENS_PER_CHARACTER_NUMERATOR) / TOKENS_PER_CHARACTER_DENOMINATOR
  )
}

export function mockListAiInstructions(): StoredInstructions[] {
  return storedInstructions()
}

export function mockSaveAiInstructions(request: SaveInstructionsRequest): StoredInstructions[] {
  const others = storedInstructions().filter(
    (row) => row.scope !== request.scope || (row.groupId ?? row.connectionId) !== request.ownerId
  )
  const content = request.content.trim()
  const saved: StoredInstructions[] = content
    ? [
        {
          id: state.nextId++,
          scope: request.scope,
          groupId: request.scope === 'group' ? request.ownerId : null,
          connectionId: request.scope === 'connection' ? request.ownerId : null,
          content: content,
          updatedAt: MOCK_TIMESTAMP,
        },
      ]
    : []
  state.instructions = [...others, ...saved]
  return state.instructions
}

export function mockPreviewAiInstructions(connectionId: string): InstructionsPreview {
  const owners = ownersOf(connectionId)
  const rows = storedInstructions().filter((row) => ownedBy(row, owners))
  const entries: InstructionEntry[] = SCOPE_ORDER.flatMap((scope) =>
    rows
      .filter((row) => row.scope === scope)
      .map((row) => ({
        scope: scope,
        ownerLabel: ownerLabelFor(owners, scope),
        content: row.content,
      }))
  )
  if (entries.length === 0) return { entries: [], composed: null, tokens: 0 }
  const sections = entries.map((entry) => `${sectionHeading(entry)}\n${entry.content}`)
  const composed = [BLOCK_PREAMBLE, ...sections].join(SECTION_SEPARATOR)
  return { entries: entries, composed: composed, tokens: estimateTokens(composed) }
}

export function mockListAiSkills(): AiSkill[] {
  return storedSkills()
}

export function mockSaveAiSkill(request: SaveSkillRequest): AiSkill {
  const id = request.id ?? state.nextId++
  const saved: AiSkill = {
    id: id,
    scope: request.scope,
    groupId: request.scope === 'group' ? request.ownerId : null,
    connectionId: request.scope === 'connection' ? request.ownerId : null,
    name: request.name,
    description: request.description,
    argumentHint: request.argumentHint,
    invocation: request.invocation,
    body: request.body,
    createdAt: MOCK_TIMESTAMP,
    updatedAt: MOCK_TIMESTAMP,
  }
  state.skills = [...storedSkills().filter((skill) => skill.id !== id), saved]
  return saved
}

export function mockDeleteAiSkill(id: number): null {
  state.skills = storedSkills().filter((skill) => skill.id !== id)
  return null
}

function qualifiedLabel(owners: MockOwners, scope: AssistantScope): string {
  const label = ownerLabelFor(owners, scope)
  if (scope === 'group') return `Group: ${label}`
  if (scope === 'connection') return `Connection: ${label}`
  return label
}

interface Resolution {
  owners: MockOwners
  winners: Map<string, AssistantScope>
  result: EffectiveSkills
}

function placeSkill(skill: AiSkill, resolution: Resolution): void {
  const { owners, winners, result } = resolution
  const entry: EffectiveSkill = { skill: skill, ownerLabel: ownerLabelFor(owners, skill.scope) }
  const winner = winners.get(skill.name)
  if (winner) {
    result.overridden.push({ ...entry, overriddenBy: qualifiedLabel(owners, winner) })
    return
  }
  winners.set(skill.name, skill.scope)
  result.skills.push(entry)
}

function scopeRank(skill: AiSkill): number {
  return SCOPE_ORDER.indexOf(skill.scope)
}

export function mockListEffectiveSkills(connectionId: string): EffectiveSkills {
  const owners = ownersOf(connectionId)
  const applicable = storedSkills().filter((skill) => ownedBy(skill, owners))
  const narrowestFirst = [...applicable].sort((left, right) => scopeRank(right) - scopeRank(left))
  const resolution: Resolution = {
    owners: owners,
    winners: new Map(),
    result: { skills: [], overridden: [] },
  }
  narrowestFirst.forEach((skill) => placeSkill(skill, resolution))
  resolution.result.skills.sort((left, right) => left.skill.name.localeCompare(right.skill.name))
  return resolution.result
}

export interface MockUserSkill {
  name: string
  scope: ScopeLabel
  body: string
}

export function mockUserSkill(connectionId: string, name: string): MockUserSkill | null {
  const entry = mockListEffectiveSkills(connectionId).skills.find(
    (candidate) => candidate.skill.name === name
  )
  if (!entry) return null
  return {
    name: name,
    scope: { scope: entry.skill.scope, ownerLabel: entry.ownerLabel },
    body: entry.skill.body,
  }
}
