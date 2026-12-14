import { useId, useState } from 'react'
import type { McpAuthentication, McpDestination } from '../../../lib/ai-commands'
import { SETTINGS_MUTED_FIELD_LABEL } from '../../../lib/class-names-settings'
import { Button } from '../../common/Button'
import { Dropdown, type DropdownOption } from '../../common/Dropdown'
import { TextInput } from '../../common/TextInput'

type AuthKind = McpAuthentication['kind']

const AUTH_OPTIONS: DropdownOption<AuthKind>[] = [
  { value: 'oAuth', label: 'Browser sign-in (OAuth)' },
  { value: 'bearer', label: 'Bearer token' },
  { value: 'apiKey', label: 'API key' },
]

const AUTHENTICATIONS: Record<AuthKind, McpAuthentication> = {
  oAuth: { kind: 'oAuth', issuer: null, clientId: null },
  bearer: { kind: 'bearer' },
  apiKey: { kind: 'apiKey' },
}

interface ServerDraft {
  name: string
  endpoint: string
  authKind: AuthKind
}

const EMPTY_DRAFT: ServerDraft = { name: '', endpoint: '', authKind: 'oAuth' }

function isComplete(draft: ServerDraft): boolean {
  const hasName = draft.name.trim() !== ''
  const hasEndpoint = draft.endpoint.trim() !== ''
  return hasName && hasEndpoint
}

export interface AddMcpServerFormProps {
  disabled: boolean
  onAdd: (destination: McpDestination) => Promise<void>
}

export function AddMcpServerForm({ disabled, onAdd }: AddMcpServerFormProps) {
  const [draft, setDraft] = useState<ServerDraft>(EMPTY_DRAFT)
  const nameId = useId()
  const endpointId = useId()
  const authId = useId()
  const authLabelId = useId()
  const submit = async () => {
    await onAdd({
      name: draft.name.trim(),
      endpoint: draft.endpoint.trim(),
      authentication: AUTHENTICATIONS[draft.authKind],
    })
    setDraft(EMPTY_DRAFT)
  }
  return (
    <div className="flex flex-col gap-2" data-testid="mcp-add-server">
      <label htmlFor={nameId} className={SETTINGS_MUTED_FIELD_LABEL}>
        Server name
      </label>
      <TextInput
        id={nameId}
        value={draft.name}
        disabled={disabled}
        onChange={(event) => setDraft({ ...draft, name: event.target.value })}
      />
      <label htmlFor={endpointId} className={SETTINGS_MUTED_FIELD_LABEL}>
        HTTPS endpoint
      </label>
      <TextInput
        id={endpointId}
        value={draft.endpoint}
        placeholder="https://example.org/mcp"
        disabled={disabled}
        fieldWidth="wide"
        onChange={(event) => setDraft({ ...draft, endpoint: event.target.value })}
      />
      <span id={authLabelId} className={SETTINGS_MUTED_FIELD_LABEL}>
        Authentication
      </span>
      <Dropdown<AuthKind>
        id={authId}
        labelledBy={authLabelId}
        options={AUTH_OPTIONS}
        value={draft.authKind}
        disabled={disabled}
        onChange={(authKind) => setDraft({ ...draft, authKind: authKind })}
      />
      <div>
        <Button
          size="sm"
          disabled={disabled || !isComplete(draft)}
          onClick={() => void submit()}
          data-testid="mcp-add-server-button"
        >
          Add server
        </Button>
      </div>
    </div>
  )
}
