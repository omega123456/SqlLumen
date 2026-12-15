import { EyeIcon } from '@phosphor-icons/react'
import type { ConnectionGroup, SavedConnection } from '../../../types/connection'
import { Dropdown } from '../../common/Dropdown'
import { SettingsRow } from '../SettingsRow'
import { connectionDescription } from './scope-targets'

export interface ConnectionScopePickerProps {
  id: string
  title: string
  description: string
  connections: readonly SavedConnection[]
  groups: readonly ConnectionGroup[]
  value: string | null
  onChange: (connectionId: string) => void
}

export function ConnectionScopePicker(props: ConnectionScopePickerProps) {
  const { connections } = props
  if (connections.length === 0) return null
  const options = connections.map((connection) => ({
    value: connection.id,
    label: connection.name,
    description: connectionDescription(connection, props.groups),
  }))
  return (
    <SettingsRow icon={EyeIcon} title={props.title} description={props.description}>
      <div className="w-60 max-w-full">
        <Dropdown
          id={props.id}
          data-testid={props.id}
          ariaLabel={props.title}
          options={options}
          value={props.value ?? ''}
          onChange={props.onChange}
        />
      </div>
    </SettingsRow>
  )
}
