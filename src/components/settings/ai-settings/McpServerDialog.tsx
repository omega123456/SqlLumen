import { useId, useState, type FormEvent } from 'react'
import { CaretDown, CaretRight } from '@phosphor-icons/react'
import type {
  ConfigureMcpServerRequest,
  McpAuthentication,
  McpDestination,
  McpServerSnapshot,
} from '../../../lib/ai-commands'
import { logFrontend } from '../../../lib/app-log-commands'
import { joinClassNames, SCROLLBAR } from '../../../lib/class-names'
import {
  DIALOG_FIELD_LABEL,
  DIALOG_HEADER_TITLE,
  DIALOG_PANEL_FOOTER,
} from '../../../lib/class-names-dialog'
import { toErrorMessage } from '../../../lib/error-message'
import { Button } from '../../common/Button'
import { Dropdown, type DropdownOption } from '../../common/Dropdown'
import { InfoBar } from '../../common/InfoBar'
import { TextInput } from '../../common/TextInput'
import { DialogShell } from '../../dialogs/DialogShell'

type AuthKind = McpAuthentication['kind']

const AUTH_OPTIONS: DropdownOption<AuthKind>[] = [
  { value: 'oAuth', label: 'Browser sign-in (OAuth)' },
  { value: 'bearer', label: 'Bearer token' },
  { value: 'apiKey', label: 'API key' },
]

interface ServerDraft {
  name: string
  endpoint: string
  authKind: AuthKind
  clientId: string
  issuer: string
}

function serverDraft(destination?: McpDestination): ServerDraft {
  if (!destination) return { name: '', endpoint: '', authKind: 'oAuth', clientId: '', issuer: '' }
  const { name, endpoint, authentication } = destination
  const oauth = authentication.kind === 'oAuth' ? authentication : null
  return {
    name: name,
    endpoint: endpoint,
    authKind: authentication.kind,
    clientId: oauth?.clientId ?? '',
    issuer: oauth?.issuer ?? '',
  }
}

function authenticationFor(draft: ServerDraft): McpAuthentication {
  if (draft.authKind !== 'oAuth') return { kind: draft.authKind }
  return {
    kind: 'oAuth',
    clientId: draft.clientId.trim() || null,
    issuer: draft.issuer.trim() || null,
  }
}

function destinationFor(draft: ServerDraft): McpDestination {
  return {
    name: draft.name.trim(),
    endpoint: draft.endpoint.trim(),
    authentication: authenticationFor(draft),
  }
}

interface ServerFieldProps {
  label: string
  value: string
  placeholder: string
  hint?: string
  onChange: (value: string) => void
}

function ServerField({ label, value, placeholder, hint, onChange }: ServerFieldProps) {
  const inputId = useId()
  const hintId = useId()
  return (
    <div>
      <label htmlFor={inputId} className={DIALOG_FIELD_LABEL}>
        {label}
      </label>
      <TextInput
        id={inputId}
        value={value}
        placeholder={placeholder}
        aria-describedby={hint ? hintId : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint && (
        <p
          id={hintId}
          className="mt-1 text-caption text-light-on-surface-variant dark:text-dark-on-surface-variant"
        >
          {hint}
        </p>
      )}
    </div>
  )
}

interface FieldsProps {
  draft: ServerDraft
  editing: boolean
  onChange: (draft: ServerDraft) => void
}

function SignInOptions({ draft, editing, onChange }: FieldsProps) {
  const panelId = useId()
  const [open, setOpen] = useState(editing)
  const custom = draft.clientId.trim() !== '' || draft.issuer.trim() !== ''
  const Caret = open ? CaretDown : CaretRight
  return (
    <div className="rounded-card border border-light-stroke-card dark:border-dark-stroke-card">
      <Button
        variant="subtle"
        className="w-full"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
      >
        <Caret size={12} aria-hidden />
        <span className="flex-1 text-left">Sign-in options</span>
        <span className="text-caption text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {custom ? 'Custom' : 'Automatic'}
        </span>
      </Button>
      <div id={panelId} hidden={!open}>
        {open && (
          <div className="flex flex-col gap-4 border-t border-light-stroke-divider p-3 dark:border-dark-stroke-divider">
            <ServerField
              label="Client ID"
              value={draft.clientId}
              placeholder="Registered automatically"
              hint="Only if the sign-in server refuses automatic registration."
              onChange={(clientId) => onChange({ ...draft, clientId: clientId })}
            />
            <ServerField
              label="Authorization server"
              value={draft.issuer}
              placeholder="Discovered from the MCP server"
              hint="Pins the sign-in server instead of the one the MCP server names."
              onChange={(issuer) => onChange({ ...draft, issuer: issuer })}
            />
          </div>
        )}
      </div>
    </div>
  )
}

function ServerFields({ draft, editing, onChange }: FieldsProps) {
  const authId = useId()
  const authLabelId = useId()
  return (
    <>
      <ServerField
        label="Name"
        value={draft.name}
        placeholder="Operations handbook"
        onChange={(name) => onChange({ ...draft, name: name })}
      />
      <ServerField
        label="HTTPS endpoint"
        value={draft.endpoint}
        placeholder="https://example.org/mcp"
        onChange={(endpoint) => onChange({ ...draft, endpoint: endpoint })}
      />
      <div>
        <span id={authLabelId} className={DIALOG_FIELD_LABEL}>
          Authentication
        </span>
        <Dropdown<AuthKind>
          id={authId}
          labelledBy={authLabelId}
          options={AUTH_OPTIONS}
          value={draft.authKind}
          triggerWidth="fill"
          onChange={(authKind) => onChange({ ...draft, authKind: authKind })}
        />
      </div>
      {draft.authKind === 'oAuth' && (
        <SignInOptions draft={draft} editing={editing} onChange={onChange} />
      )}
    </>
  )
}

interface McpServerDialogProps {
  server: McpServerSnapshot | null
  configure: (request: ConfigureMcpServerRequest) => Promise<McpServerSnapshot[]>
  onSaved: (servers: McpServerSnapshot[]) => void
  onClose: () => void
}

function useServerForm({ server, configure, onSaved, onClose }: McpServerDialogProps) {
  const [draft, setDraft] = useState(() => serverDraft(server?.destination))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const destination = destinationFor(draft)
  const disabled = saving || !destination.name || !destination.endpoint
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (disabled) return
    setSaving(true)
    try {
      const servers = await configure({
        serverId: server?.id ?? null,
        destination: destination,
      })
      onSaved(servers)
    } catch (failure) {
      const message = toErrorMessage(failure)
      logFrontend('warn', `[mcp-settings] ${message}`)
      setError(message)
      setSaving(false)
    }
  }
  return { draft, setDraft, saving, disabled, error, submit, onClose }
}

export function McpServerDialog(props: McpServerDialogProps) {
  const { server } = props
  const form = useServerForm(props)
  const title = server ? `Edit ${server.destination.name}` : 'Add MCP server'
  return (
    <DialogShell
      isOpen
      onClose={form.onClose}
      nonDismissible={form.saving}
      ariaLabel={title}
      testId="mcp-server-dialog"
      panelPadding={false}
      fillMaxWidth
      panelClassName="flex max-h-viewport-inset-height flex-col overflow-hidden"
      formProps={{
        onSubmit: form.submit,
        onKeyDown: (event) => {
          if (event.key !== 'Escape') return
          event.stopPropagation()
          if (!form.saving) form.onClose()
        },
      }}
    >
      <div
        className={joinClassNames(['flex min-h-0 flex-col gap-3 overflow-y-auto p-6', SCROLLBAR])}
      >
        <h2 className={DIALOG_HEADER_TITLE}>{title}</h2>
        <fieldset disabled={form.saving} className="flex min-w-0 flex-col gap-4">
          <ServerFields draft={form.draft} editing={server !== null} onChange={form.setDraft} />
        </fieldset>
        {server && (
          <p className="text-caption text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Changing the endpoint or sign-in turns the server off and signs you out.
          </p>
        )}
        {form.error && <InfoBar severity="error" message={form.error} />}
      </div>
      <div className={DIALOG_PANEL_FOOTER}>
        <Button disabled={form.saving} onClick={form.onClose}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant="accent"
          disabled={form.disabled}
          data-testid="mcp-save-server"
        >
          {server ? 'Save' : 'Add server'}
        </Button>
      </div>
    </DialogShell>
  )
}
