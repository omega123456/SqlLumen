import { ASSISTANT_ACCENT_ICON } from '../../lib/class-names-assistant'
import { DEFAULT_TOOL_ICON, TOOL_ICONS } from './tool-evidence-model'

const TOOL_ICON_SIZE = 14

export function ToolIcon({ tool }: { tool: string }) {
  const Icon = TOOL_ICONS[tool] ?? DEFAULT_TOOL_ICON
  return <Icon size={TOOL_ICON_SIZE} className={ASSISTANT_ACCENT_ICON} aria-hidden />
}
