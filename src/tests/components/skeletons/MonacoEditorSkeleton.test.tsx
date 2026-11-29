import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import MonacoEditorSkeleton from '../../../components/skeletons/MonacoEditorSkeleton'
import { requireDefined } from '../../helpers/assertion-utils'

const SKELETON_LINE_COUNT = 8

describe('MonacoEditorSkeleton', () => {
  it('renders without errors', () => {
    const { container } = render(<MonacoEditorSkeleton />)
    expect(container.firstElementChild).toBeTruthy()
  })

  it('renders gutter and 8 code lines', () => {
    const { container } = render(<MonacoEditorSkeleton />)
    const root = requireDefined(container.firstElementChild, 'skeleton root')
    expect(Array.from(root.children).map((child) => child.tagName)).toEqual(['DIV', 'DIV'])
    const codeArea = root.children[1]
    expect(Array.from(codeArea.children).map((line) => line.tagName)).toEqual(
      Array(SKELETON_LINE_COUNT).fill('DIV')
    )
  })
})
