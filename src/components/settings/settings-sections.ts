import { GearSix, Code, Table, FileText, Keyboard, ArrowsClockwise } from '@phosphor-icons/react'
import type { SettingsSection } from '../../types/schema'

export const SETTINGS_SECTIONS: { id: SettingsSection; label: string; Icon?: typeof GearSix }[] = [
  { id: 'general', label: 'General', Icon: GearSix },
  { id: 'editor', label: 'Editor', Icon: Code },
  { id: 'results', label: 'Results', Icon: Table },
  { id: 'logging', label: 'Logging', Icon: FileText },
  { id: 'shortcuts', label: 'Shortcuts', Icon: Keyboard },
  { id: 'ai', label: 'Assistant' },
  { id: 'ai-connection', label: 'Connection & models' },
  { id: 'ai-tools', label: 'Tools (MCP)' },
  { id: 'ai-memories', label: 'Memories' },
  { id: 'ai-instructions', label: 'Instructions' },
  { id: 'ai-skills', label: 'Skills' },
  { id: 'updates', label: 'Updates', Icon: ArrowsClockwise },
]
