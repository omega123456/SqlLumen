import { withoutKey } from '../../lib/record-utils'
import { useAssistantStore, type ComposerCommand } from './sessions'

export function setComposerCommand(connectionId: string, command: ComposerCommand): void {
  useAssistantStore.setState((state) => ({
    composerCommands: { ...state.composerCommands, [connectionId]: command },
  }))
}

export function clearComposerCommand(connectionId: string): void {
  useAssistantStore.setState((state) => ({
    composerCommands: withoutKey(state.composerCommands, connectionId),
  }))
}
