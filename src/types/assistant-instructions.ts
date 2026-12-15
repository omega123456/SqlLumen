export type AssistantScope = 'global' | 'group' | 'connection'

export interface ScopeLabel {
  scope: AssistantScope
  ownerLabel: string
}

export interface SkillInvocation {
  callId: string
  name: string
  scope: ScopeLabel
  content: string
}

export interface InstructionsUpdate {
  scopes: ScopeLabel[]
}
