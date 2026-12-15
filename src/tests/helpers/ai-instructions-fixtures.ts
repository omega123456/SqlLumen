import type {
  AiSkill,
  EffectiveSkills,
  InstructionsPreview,
  StoredInstructions,
} from '../../lib/ai-instructions-commands'
import type { SlashMenuItem } from '../../lib/slash-commands'
import type { ConnectionGroup, SavedConnection } from '../../types/connection'
import { makeSavedConnection } from './connection-test-utils'

export const SKILLS_PROFILE_ID = 'profile-commerce'
export const LOOSE_PROFILE_ID = 'profile-analytics'
export const SKILLS_GROUP_ID = 'group-production'
const TIMESTAMP = '2026-12-15T09:00:00.000000+00:00'

export const SKILLS_GROUP: ConnectionGroup = {
  id: SKILLS_GROUP_ID,
  name: 'Production',
  parentId: null,
  sortOrder: 0,
  createdAt: TIMESTAMP,
  color: null,
}

export const SKILLS_CONNECTIONS: SavedConnection[] = [
  makeSavedConnection({ id: SKILLS_PROFILE_ID, name: 'Commerce', groupId: SKILLS_GROUP_ID }),
  makeSavedConnection({ id: LOOSE_PROFILE_ID, name: 'Analytics', groupId: null }),
]

function skill(fields: Omit<AiSkill, 'createdAt' | 'updatedAt'>): AiSkill {
  return { ...fields, createdAt: TIMESTAMP, updatedAt: TIMESTAMP }
}

export const CHECK_NAMING_SKILL = skill({
  id: 1,
  scope: 'connection',
  groupId: null,
  connectionId: SKILLS_PROFILE_ID,
  name: 'check-naming',
  description: 'Check tables against our naming rules.',
  argumentHint: 'table or schema',
  invocation: 'both',
  body: '1. Read the columns.\n2. Flag plural names.',
})

export const REVENUE_SKILL = skill({
  id: 2,
  scope: 'connection',
  groupId: null,
  connectionId: SKILLS_PROFILE_ID,
  name: 'monthly-revenue',
  description: 'Build the monthly revenue report.',
  argumentHint: '',
  invocation: 'user',
  body: 'Sum orders minus refunds.',
})

export const SLOW_QUERY_GROUP_SKILL = skill({
  id: 3,
  scope: 'group',
  groupId: SKILLS_GROUP_ID,
  connectionId: null,
  name: 'explain-slow-query',
  description: 'Explain why a query is slow.',
  argumentHint: 'query',
  invocation: 'both',
  body: 'Run EXPLAIN ANALYZE.',
})

export const SLOW_QUERY_GLOBAL_SKILL = skill({
  id: 4,
  scope: 'global',
  groupId: null,
  connectionId: null,
  name: 'explain-slow-query',
  description: 'Explain a slow query.',
  argumentHint: 'query',
  invocation: 'both',
  body: 'Explain the plan.',
})

export const PII_SKILL = skill({
  id: 5,
  scope: 'global',
  groupId: null,
  connectionId: null,
  name: 'pii-scan',
  description: 'Find personal data.',
  argumentHint: 'schema',
  invocation: 'model',
  body: 'List personal columns.',
})

export const ALL_SKILLS: AiSkill[] = [
  CHECK_NAMING_SKILL,
  REVENUE_SKILL,
  SLOW_QUERY_GROUP_SKILL,
  SLOW_QUERY_GLOBAL_SKILL,
  PII_SKILL,
]

export const COMMERCE_SKILLS: EffectiveSkills = {
  skills: [
    { skill: CHECK_NAMING_SKILL, ownerLabel: 'Commerce' },
    { skill: SLOW_QUERY_GROUP_SKILL, ownerLabel: 'Production' },
    { skill: REVENUE_SKILL, ownerLabel: 'Commerce' },
    { skill: PII_SKILL, ownerLabel: 'Global' },
  ],
  overridden: [
    {
      skill: SLOW_QUERY_GLOBAL_SKILL,
      ownerLabel: 'Global',
      overriddenBy: 'Group: Production',
    },
  ],
}

export const COMMERCE_MENU_SKILLS: SlashMenuItem[] = [
  {
    kind: 'skill',
    name: 'check-naming',
    description: 'Check tables against our naming rules.',
    argumentHint: 'table or schema',
    scope: 'connection',
    scopeLabel: 'Commerce',
  },
  {
    kind: 'skill',
    name: 'explain-slow-query',
    description: 'Explain why a query is slow.',
    argumentHint: 'query',
    scope: 'group',
    scopeLabel: 'Production',
  },
  {
    kind: 'skill',
    name: 'monthly-revenue',
    description: 'Build the monthly revenue report.',
    argumentHint: '',
    scope: 'connection',
    scopeLabel: 'Commerce',
  },
]

export const REMEMBER_MENU_ITEM: SlashMenuItem = {
  kind: 'command',
  name: 'remember',
  description: 'Save a note to memory',
  argumentHint: 'note to save',
  scope: 'builtin',
  scopeLabel: 'Built-in',
}

export const STORED_INSTRUCTIONS: StoredInstructions[] = [
  {
    id: 1,
    scope: 'global',
    groupId: null,
    connectionId: null,
    content: 'Answer in British English.',
    updatedAt: TIMESTAMP,
  },
  {
    id: 2,
    scope: 'connection',
    groupId: null,
    connectionId: SKILLS_PROFILE_ID,
    content: 'Money columns are integers in pence.',
    updatedAt: TIMESTAMP,
  },
]

export const COMMERCE_PREVIEW: InstructionsPreview = {
  entries: [
    { scope: 'global', ownerLabel: 'Global', content: 'Answer in British English.' },
    {
      scope: 'connection',
      ownerLabel: 'Commerce',
      content: 'Money columns are integers in pence.',
    },
  ],
  composed:
    'INSTRUCTIONS FROM THE USER\nThey apply in this order. When two conflict, follow the later one.\n\n[Global]\nAnswer in British English.\n\n[Connection: Commerce]\nMoney columns are integers in pence.',
  tokens: 52,
}
