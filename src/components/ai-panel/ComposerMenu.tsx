import { useId, type ReactNode } from 'react'
import { Dropdown, type DropdownOption } from '../common/Dropdown'
import { DescribedOption } from '../common/dropdown/DescribedOption'

const MENU_WIDTH_PX = 288
const MENU_MAX_HEIGHT_PX = 420
const CARET_SIZE_PX = 10
const MENU_GAP_PX = 8

export interface ComposerMenuProps<TValue extends string> {
  options: DropdownOption<TValue>[]
  value: TValue
  onChange: (value: TValue) => void
  ariaLabel: string
  heading: string
  footer?: ReactNode
  trigger: ReactNode
  triggerTone: string
  optionIcon?: (value: TValue) => ReactNode
  disabled?: boolean
  'data-testid': string
}

export function ComposerMenu<TValue extends string>(props: ComposerMenuProps<TValue>) {
  const id = useId()
  return (
    <Dropdown<TValue>
      id={id}
      ariaLabel={props.ariaLabel}
      listAriaLabel={props.heading}
      options={props.options}
      value={props.value}
      onChange={props.onChange}
      disabled={props.disabled}
      triggerChrome="inline"
      triggerWidth="auto"
      triggerClassName={props.triggerTone}
      chevronSize={CARET_SIZE_PX}
      optionChrome="check"
      panelHeading={props.heading}
      panelFooter={props.footer}
      minPanelWidth={MENU_WIDTH_PX}
      maxPanelHeight={MENU_MAX_HEIGHT_PX}
      panelGap={MENU_GAP_PX}
      renderTriggerValue={() => props.trigger}
      renderOptionLabel={(option) => (
        <DescribedOption
          label={option.label}
          description={option.description}
          icon={props.optionIcon?.(option.value)}
        />
      )}
      data-testid={props['data-testid']}
    />
  )
}
