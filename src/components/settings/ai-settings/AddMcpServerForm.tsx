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

interface OAuthDraft {
  clientId: string
  issuer: string
}

interface ServerDraft {
  name: string
  endpoint: string
  authKind: AuthKind
  oAuth: OAuthDraft
}

const EMPTY_DRAFT: ServerDraft = {
  name: '',
  endpoint: '',
  authKind: 'oAuth',
  oAuth: { clientId: '', issuer: '' },
}

function optionalText(value: string): string | null {
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

const AUTHENTICATIONS: Record<AuthKind, (draft: ServerDraft) => McpAuthentication> = {
  oAuth: (draft) => ({
    kind: 'oAuth',
    issuer: optionalText(draft.oAuth.issuer),
    clientId: optionalText(draft.oAuth.clientId),
  }),
  bearer: () => ({ kind: 'bearer' }),
  apiKey: () => ({ kind: 'apiKey' }),
}

function isComplete(draft: ServerDraft): boolean {
  const hasName = draft.name.trim() !== ''
  const hasEndpoint = draft.endpoint.trim() !== ''
  return hasName && hasEndpoint
}

interface OAuthFieldsProps {
  draft: OAuthDraft
  disabled: boolean
  onChange: (draft: OAuthDraft) => void
}

function OAuthFields({ draft, disabled, onChange }: OAuthFieldsProps) {
  const clientIdId = useId()
  const issuerId = useId()
  return (
    <>
      <label htmlFor={clientIdId} className={SETTINGS_MUTED_FIELD_LABEL}>
        Client ID (optional)
      </label>
      <TextInput
        id={clientIdId}
        value={draft.clientId}
        placeholder="Registered automatically"
        disabled={disabled}
        onChange={(event) => onChange({ ...draft, clientId: event.target.value })}
      />
      <label htmlFor={issuerId} className={SETTINGS_MUTED_FIELD_LABEL}>
        Authorization server (optional)
      </label>
      <TextInput
        id={issuerId}
        value={draft.issuer}
        placeholder="Discovered from the server"
        disabled={disabled}
        fieldWidth="wide"
        onChange={(event) => onChange({ ...draft, issuer: event.target.value })}
      />
    </>
  )
}

interface AuthenticationFieldsProps {
  draft: ServerDraft
  disabled: boolean
  onChange: (draft: ServerDraft) => void
}

function AuthenticationFields({ draft, disabled, onChange }: AuthenticationFieldsProps) {
  const authId = useId()
  const authLabelId = useId()
  const usesOAuth = draft.authKind === 'oAuth'
  return (
    <>
      <span id={authLabelId} className={SETTINGS_MUTED_FIELD_LABEL}>
        Authentication
      </span>
      <Dropdown<AuthKind>
        id={authId}
        labelledBy={authLabelId}
        options={AUTH_OPTIONS}
        value={draft.authKind}
        disabled={disabled}
        onChange={(authKind) => onChange({ ...draft, authKind: authKind })}
      />
      {usesOAuth && (
        <OAuthFields
          draft={draft.oAuth}
          disabled={disabled}
          onChange={(oAuth) => onChange({ ...draft, oAuth: oAuth })}
        />
      )}
    </>
  )
}

export interface AddMcpServerFormProps {
  disabled: boolean
  onAdd: (destination: McpDestination) => Promise<void>
}

export function AddMcpServerForm({ disabled, onAdd }: AddMcpServerFormProps) {
  const [draft, setDraft] = useState<ServerDraft>(EMPTY_DRAFT)
  const nameId = useId()
  const endpointId = useId()
  const submit = async () => {
    await onAdd({
      name: draft.name.trim(),
      endpoint: draft.endpoint.trim(),
      authentication: AUTHENTICATIONS[draft.authKind](draft),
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
      <AuthenticationFields draft={draft} disabled={disabled} onChange={setDraft} />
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
