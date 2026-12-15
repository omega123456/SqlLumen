import { afterEach, describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Dropdown } from '../../../../components/common/Dropdown'
import { dispatchWorkspaceTabDeactivated } from '../../../../lib/workspace-tab-activity-events'
import { domRect } from '../../../helpers/dom-test-utils'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  VIEWPORT_HEIGHT_PX,
  MEASURED_LONG_OPTION_WIDTH_PX,
  cleanUpDropdownTest,
  options,
} from './test-helpers'
import {
  BOTTOM_EDGE_TRIGGER_RECT,
  COMPACT_TRIGGER_RECT,
  END_ALIGNED_PANEL,
  RIGHT_ALIGNED_TRIGGER_RECT,
} from './Dropdown.fixtures'

describe('Dropdown', () => {
  afterEach(() => {
    cleanUpDropdownTest()
  })

  it('renders the listbox in document.body so it is not clipped by overflow ancestors', async () => {
    const user = userEvent.setup()

    render(
      <div style={{ overflow: 'hidden' }}>
        <span id="lb-portal">Pick</span>
        <Dropdown
          id="d-portal"
          labelledBy="lb-portal"
          options={options}
          value=""
          onChange={vi.fn()}
        />
      </div>
    )

    await user.click(screen.getByRole('combobox', { name: 'Pick' }))

    const listbox = screen.getByRole('listbox')
    expect(listbox.parentElement).toBe(document.body)
  })

  it('opens upward when there is not enough room below the trigger', async () => {
    const user = userEvent.setup()

    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(VIEWPORT_HEIGHT_PX)

    render(
      <>
        <span id="lb-top">Pick</span>
        <Dropdown id="d-top" labelledBy="lb-top" options={options} value="" onChange={vi.fn()} />
      </>
    )

    const trigger = screen.getByRole('combobox', { name: 'Pick' })
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(domRect(BOTTOM_EDGE_TRIGGER_RECT))

    await user.click(trigger)

    expect(screen.getByRole('listbox')).toHaveAttribute('data-placement', 'top')
  })

  it('supports multi-select without closing the listbox after each toggle', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(
      <>
        <span id="lb-multi">Pick</span>
        <Dropdown
          id="d-multi"
          labelledBy="lb-multi"
          options={options.slice(1)}
          multiple
          value={['a']}
          onChange={onChange}
        />
      </>
    )

    await user.click(screen.getByRole('button', { name: 'Pick' }))
    await user.click(screen.getByRole('option', { name: 'Beta' }))

    expect(onChange).toHaveBeenCalledWith(['a', 'b'])
    expect(screen.getByRole('listbox')).toBeInTheDocument()
  })

  it('detaches the flyout 4px below the trigger and makes it at least 140px wide', async () => {
    const user = userEvent.setup()
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        const isTrigger = this.getAttribute('role') === 'combobox'
        return isTrigger ? domRect(COMPACT_TRIGGER_RECT) : domRect()
      })

    try {
      render(
        <>
          <span id="lb-flyout">Pick</span>
          <Dropdown
            id="d-flyout"
            labelledBy="lb-flyout"
            options={options}
            value=""
            onChange={vi.fn()}
          />
        </>
      )

      await user.click(screen.getByRole('combobox', { name: 'Pick' }))

      const listbox = screen.getByRole('listbox')
      await waitFor(() => {
        expect(listbox.style.top).toBe('54px')
      })
      expect(listbox.style.left).toBe('100px')
      expect(listbox.style.width).toBe('140px')
      expect(listbox.style.getPropertyValue('--ui-dropdown-instance-option-min-height')).toBe('')
    } finally {
      rectSpy.mockRestore()
    }
  })

  it('honours minPanelWidth and the chevron size and weight props', async () => {
    const user = userEvent.setup()
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        const isTrigger = this.getAttribute('role') === 'combobox'
        return isTrigger ? domRect(COMPACT_TRIGGER_RECT) : domRect()
      })

    try {
      render(
        <Dropdown
          id="d-min-width"
          ariaLabel="Pick"
          options={options}
          value=""
          onChange={vi.fn()}
          chevronSize={12}
          chevronWeight="regular"
          minPanelWidth={220}
        />
      )

      const trigger = screen.getByRole('combobox', { name: 'Pick' })
      const chevron = trigger.querySelector('svg')
      expect(chevron).toHaveAttribute('width', '12')
      expect(chevron).toHaveAttribute('height', '12')

      await user.click(trigger)

      const listbox = screen.getByRole('listbox')
      await waitFor(() => {
        expect(listbox.style.width).toBe('220px')
      })
    } finally {
      rectSpy.mockRestore()
    }
  })

  it('lines a wider flyout up with the trigger right edge when panelAlign is end', async () => {
    const user = userEvent.setup()
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        const isTrigger = this.getAttribute('role') === 'combobox'
        return isTrigger ? domRect(RIGHT_ALIGNED_TRIGGER_RECT) : domRect()
      })

    try {
      render(
        <Dropdown
          id="d-end-aligned"
          ariaLabel="Pick"
          options={options}
          value=""
          onChange={vi.fn()}
          minPanelWidth={END_ALIGNED_PANEL.minWidth}
          panelAlign="end"
        />
      )

      await user.click(screen.getByRole('combobox', { name: 'Pick' }))

      const listbox = screen.getByRole('listbox')
      await waitFor(() => {
        expect(listbox.style.width).toBe(END_ALIGNED_PANEL.width)
      })
      expect(listbox.style.left).toBe(END_ALIGNED_PANEL.left)
    } finally {
      rectSpy.mockRestore()
    }
  })

  it('widens the flyout to fit option labels longer than the trigger', async () => {
    const user = userEvent.setup()
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        const isTrigger = this.getAttribute('role') === 'combobox'
        const isMeasuringLabelWidth = this.style.width === 'min-content'
        const labelWidth = isMeasuringLabelWidth ? MEASURED_LONG_OPTION_WIDTH_PX : 0
        return isTrigger ? domRect(COMPACT_TRIGGER_RECT) : domRect({ width: labelWidth })
      })

    try {
      render(
        <Dropdown
          id="d-content-width"
          ariaLabel="Pick"
          options={options}
          value=""
          onChange={vi.fn()}
        />
      )

      await user.click(screen.getByRole('combobox', { name: 'Pick' }))

      const listbox = screen.getByRole('listbox')
      await waitFor(() => {
        expect(listbox.style.width).toBe('264px')
      })
    } finally {
      rectSpy.mockRestore()
    }
  })

  it('closes when its owning workspace tab deactivates', async () => {
    const user = userEvent.setup()

    render(
      <>
        <span id="lb-workspace-close">Pick</span>
        <Dropdown
          id="d-workspace-close"
          labelledBy="lb-workspace-close"
          options={options}
          value=""
          onChange={vi.fn()}
          workspaceTabId="workspace-tab-1"
        />
      </>
    )

    await user.click(screen.getByRole('combobox', { name: 'Pick' }))
    expect(screen.getByRole('listbox')).toBeInTheDocument()

    act(() => {
      dispatchWorkspaceTabDeactivated('workspace-tab-1', TEST_CONNECTION_ID)
    })

    await waitFor(() => {
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    })
  })

  it('keeps the portalled listbox usable across open/close cycles', async () => {
    const user = userEvent.setup()

    render(
      <div>
        <span id="lb-cache">Pick</span>
        <Dropdown
          id="d-cache"
          labelledBy="lb-cache"
          options={options}
          value=""
          onChange={vi.fn()}
        />
      </div>
    )

    const combobox = screen.getByRole('combobox', { name: 'Pick' })
    await user.click(combobox)
    expect(screen.getByRole('listbox').parentElement).toBe(document.body)

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()

    await user.click(combobox)
    expect(screen.getByRole('listbox').parentElement).toBe(document.body)
  })

  it('ignores workspace tab deactivation events for other tabs', async () => {
    const user = userEvent.setup()

    render(
      <>
        <span id="lb-workspace-ignore">Pick</span>
        <Dropdown
          id="d-workspace-ignore"
          labelledBy="lb-workspace-ignore"
          options={options}
          value=""
          onChange={vi.fn()}
          workspaceTabId="workspace-tab-1"
        />
      </>
    )

    await user.click(screen.getByRole('combobox', { name: 'Pick' }))
    expect(screen.getByRole('listbox')).toBeInTheDocument()

    act(() => {
      dispatchWorkspaceTabDeactivated('workspace-tab-2', TEST_CONNECTION_ID)
    })

    expect(screen.getByRole('listbox')).toBeInTheDocument()
  })
})
