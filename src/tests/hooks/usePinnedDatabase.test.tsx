import { describe, it, expect, afterEach, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { findPinnedDatabaseSection, usePinnedDatabase } from '../../hooks/usePinnedDatabase'

const ROW_HEIGHT_PX = 28
const CONTAINER_HEIGHT_PX = 300
const SCROLL_INTO_SECOND_SECTION_ROWS = 10
const FIRST_SECTION_TOTAL_ROWS = 4
const COLLAPSED_SCROLL_OFFSET_PX = 10
const MID_SECTION_SCROLL_ROWS = 5
const SHORT_SECTION_CHILD_ROWS = 3
const MEDIUM_SECTION_CHILD_ROWS = 20
const TALL_SECTION_CHILD_ROWS = 30
const EXTRA_TALL_SECTION_CHILD_ROWS = 40

interface SectionSpec {
  id: string
  childRowCount: number
}

function buildContainerWithStubbedLayout(sections: SectionSpec[]): HTMLDivElement {
  const container = document.createElement('div')
  const tree = document.createElement('div')
  tree.setAttribute('role', 'tree')
  container.appendChild(tree)

  let offset = 0
  for (const spec of sections) {
    const section = document.createElement('div')
    section.dataset.databaseSection = spec.id
    const height = ROW_HEIGHT_PX * (spec.childRowCount + 1)
    if (spec.childRowCount > 0) {
      const group = document.createElement('div')
      group.setAttribute('role', 'group')
      section.appendChild(group)
    }
    const top = offset
    section.getBoundingClientRect = () => {
      const topOffset = top - container.scrollTop
      return { top: topOffset, bottom: topOffset + height, height: height } as DOMRect
    }
    offset += height
    tree.appendChild(section)
  }

  container.getBoundingClientRect = () =>
    ({ top: 0, bottom: CONTAINER_HEIGHT_PX, height: CONTAINER_HEIGHT_PX }) as DOMRect
  return container
}

function Probe({ container }: { container: HTMLElement | null }) {
  const pinned = usePinnedDatabase(container)
  return <span data-testid="pinned">{pinned ?? 'none'}</span>
}

describe('findPinnedDatabaseSection', () => {
  it('returns null when nothing has scrolled', () => {
    const container = buildContainerWithStubbedLayout([
      { id: 'db-a', childRowCount: MEDIUM_SECTION_CHILD_ROWS },
    ])
    expect(findPinnedDatabaseSection(container)).toBeNull()
  })

  it('returns the expanded section crossing the top edge', () => {
    const container = buildContainerWithStubbedLayout([
      { id: 'db-a', childRowCount: SHORT_SECTION_CHILD_ROWS },
      { id: 'db-b', childRowCount: TALL_SECTION_CHILD_ROWS },
    ])
    container.scrollTop = ROW_HEIGHT_PX * SCROLL_INTO_SECOND_SECTION_ROWS
    expect(findPinnedDatabaseSection(container)).toBe('db-b')
  })

  it('releases at the end of the section', () => {
    const container = buildContainerWithStubbedLayout([
      { id: 'db-a', childRowCount: SHORT_SECTION_CHILD_ROWS },
      { id: 'db-b', childRowCount: 0 },
    ])
    container.scrollTop = ROW_HEIGHT_PX * FIRST_SECTION_TOTAL_ROWS
    expect(findPinnedDatabaseSection(container)).toBeNull()
  })

  it('never pins a collapsed database', () => {
    const container = buildContainerWithStubbedLayout([
      { id: 'db-a', childRowCount: 0 },
      { id: 'db-b', childRowCount: 0 },
    ])
    container.scrollTop = COLLAPSED_SCROLL_OFFSET_PX
    expect(findPinnedDatabaseSection(container)).toBeNull()
  })
})

describe('usePinnedDatabase', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('returns null without a container', () => {
    render(<Probe container={null} />)
    expect(screen.getByTestId('pinned')).toHaveTextContent('none')
  })

  it('updates on scroll', async () => {
    const container = buildContainerWithStubbedLayout([
      { id: 'db-a', childRowCount: EXTRA_TALL_SECTION_CHILD_ROWS },
    ])
    document.body.appendChild(container)

    render(<Probe container={container} />)
    await waitFor(() => expect(screen.getByTestId('pinned')).toHaveTextContent('none'))

    container.scrollTop = ROW_HEIGHT_PX * MID_SECTION_SCROLL_ROWS
    act(() => {
      container.dispatchEvent(new Event('scroll'))
    })
    await waitFor(() => expect(screen.getByTestId('pinned')).toHaveTextContent('db-a'))

    container.remove()
  })

  it('updates when the rows change without scrolling', async () => {
    const container = buildContainerWithStubbedLayout([
      { id: 'db-a', childRowCount: EXTRA_TALL_SECTION_CHILD_ROWS },
    ])
    container.scrollTop = ROW_HEIGHT_PX * MID_SECTION_SCROLL_ROWS
    document.body.appendChild(container)

    render(<Probe container={container} />)
    await waitFor(() => expect(screen.getByTestId('pinned')).toHaveTextContent('db-a'))

    const collapseDatabase = () => container.querySelector('[role="group"]')?.remove()
    act(collapseDatabase)
    await waitFor(() => expect(screen.getByTestId('pinned')).toHaveTextContent('none'))

    container.remove()
  })

  it('stops listening after unmount', async () => {
    const container = buildContainerWithStubbedLayout([
      { id: 'db-a', childRowCount: EXTRA_TALL_SECTION_CHILD_ROWS },
    ])
    document.body.appendChild(container)
    const removeSpy = vi.spyOn(container, 'removeEventListener')

    function Toggle() {
      const [shown, setShown] = useState(true)
      return (
        <>
          <button type="button" onClick={() => setShown(false)}>
            hide
          </button>
          {shown && <Probe container={container} />}
        </>
      )
    }

    render(<Toggle />)
    await waitFor(() => expect(screen.getByTestId('pinned')).toHaveTextContent('none'))
    act(() => {
      screen.getByText('hide').click()
    })

    expect(removeSpy).toHaveBeenCalledWith('scroll', expect.any(Function))
    container.remove()
  })
})
