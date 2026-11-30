import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import { StatusBar } from '../../../../components/layout/StatusBar'
import { useSchemaIndexStore } from '../../../../stores/schema-index-store'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  ANIMATION_FRAME_MS,
  READY_FLASH_EXPIRE_MS,
  ERROR_FLASH_EXPIRE_MS,
  setupActiveConnection,
  setUpStatusBarTest,
  cleanUpStatusBarTest,
  resetSchemaIndexingIndicator,
} from './test-helpers'
import { SCHEMA_INDEX_FIXTURES } from './StatusBar.fixtures'

beforeEach(() => {
  setUpStatusBarTest()
})
afterEach(async () => {
  await cleanUpStatusBarTest()
})

describe('StatusBar', () => {
  describe('schema indexing indicator', () => {
    afterEach(() => {
      resetSchemaIndexingIndicator()
    })

    it('shows completion flash when status transitions to ready', () => {
      vi.useFakeTimers()
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: SCHEMA_INDEX_FIXTURES.embeddingComplete,
        },
      })

      const { rerender } = render(<StatusBar />)

      expect(screen.getByTestId('indexing-indicator')).toBeInTheDocument()

      act(() => {
        useSchemaIndexStore.setState({
          connections: {
            [TEST_CONNECTION_ID]: {
              ...SCHEMA_INDEX_FIXTURES.readyComplete,
              lastBuildTimestamp: Date.now(),
            },
          },
        })
        rerender(<StatusBar />)
      })

      act(() => {
        vi.advanceTimersByTime(ANIMATION_FRAME_MS)
      })

      expect(screen.getByTestId('indexing-ready')).toBeInTheDocument()
      expect(screen.queryByTestId('indexing-indicator')).not.toBeInTheDocument()
    })

    it('completion flash disappears after 2 seconds', () => {
      vi.useFakeTimers()
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: SCHEMA_INDEX_FIXTURES.embeddingComplete,
        },
      })

      render(<StatusBar />)

      act(() => {
        useSchemaIndexStore.setState({
          connections: {
            [TEST_CONNECTION_ID]: {
              ...SCHEMA_INDEX_FIXTURES.readyComplete,
              lastBuildTimestamp: Date.now(),
            },
          },
        })
      })

      act(() => {
        vi.advanceTimersByTime(ANIMATION_FRAME_MS)
      })

      expect(screen.getByTestId('indexing-ready')).toBeInTheDocument()

      act(() => {
        vi.advanceTimersByTime(READY_FLASH_EXPIRE_MS)
      })

      expect(screen.queryByTestId('indexing-ready')).not.toBeInTheDocument()
    })

    it('shows error flash when status transitions to error', () => {
      vi.useFakeTimers()
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: SCHEMA_INDEX_FIXTURES.embeddingHalfway,
        },
      })

      const { rerender } = render(<StatusBar />)

      act(() => {
        useSchemaIndexStore.setState({
          connections: {
            [TEST_CONNECTION_ID]: SCHEMA_INDEX_FIXTURES.errorConnectionLost,
          },
        })
        rerender(<StatusBar />)
      })

      act(() => {
        vi.advanceTimersByTime(ANIMATION_FRAME_MS)
      })

      expect(screen.getByTestId('indexing-error')).toBeInTheDocument()
      expect(screen.queryByTestId('indexing-indicator')).not.toBeInTheDocument()
    })

    it('error flash disappears after 3 seconds', () => {
      vi.useFakeTimers()
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: SCHEMA_INDEX_FIXTURES.embeddingHalfway,
        },
      })

      render(<StatusBar />)

      act(() => {
        useSchemaIndexStore.setState({
          connections: {
            [TEST_CONNECTION_ID]: SCHEMA_INDEX_FIXTURES.errorFailed,
          },
        })
      })

      act(() => {
        vi.advanceTimersByTime(ANIMATION_FRAME_MS)
      })

      expect(screen.getByTestId('indexing-error')).toBeInTheDocument()

      act(() => {
        vi.advanceTimersByTime(ERROR_FLASH_EXPIRE_MS)
      })

      expect(screen.queryByTestId('indexing-error')).not.toBeInTheDocument()
    })
  })
})
