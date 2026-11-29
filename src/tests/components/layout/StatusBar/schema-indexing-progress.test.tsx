import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import { StatusBar } from '../../../../components/layout/StatusBar'
import { useThemeStore } from '../../../../stores/theme-store'
import { useSchemaIndexStore } from '../../../../stores/schema-index-store'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  setupActiveConnection,
  setUpStatusBarTest,
  cleanUpStatusBarTest,
  resetSchemaIndexingIndicator,
} from './test-helpers'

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

    it('shows indexing indicator with correct table counts when status is building', () => {
      useThemeStore.setState({ resolvedTheme: 'dark' })
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'building',
            phase: 'embedding',
            tablesDone: 3,
            tablesTotal: 10,
            lastBuildTimestamp: 0,
          },
        },
      })

      render(<StatusBar />)

      expect(screen.getByTestId('indexing-indicator')).toBeInTheDocument()
      expect(screen.getByTestId('indexing-text')).toHaveTextContent('Indexing 3/10')
    })

    it('shows "Reading schema..." during loading_schema phase with no tables yet (dark)', () => {
      useThemeStore.setState({ resolvedTheme: 'dark' })
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'building',
            phase: 'loading_schema',
            tablesDone: 0,
            tablesTotal: 0,
            lastBuildTimestamp: 0,
          },
        },
      })

      render(<StatusBar />)

      expect(screen.getByTestId('indexing-text')).toHaveTextContent('Reading schema...')
    })

    it('shows table count during loading_schema phase when tablesDone > 0', () => {
      useThemeStore.setState({ resolvedTheme: 'dark' })
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'building',
            phase: 'loading_schema',
            tablesDone: 12,
            tablesTotal: 0,
            lastBuildTimestamp: 0,
          },
        },
      })

      render(<StatusBar />)

      expect(screen.getByTestId('indexing-text')).toHaveTextContent('Reading schema (12 tables)...')
    })

    it('shows count-based finalizing indicator after embedding table progress reaches completion', () => {
      useThemeStore.setState({ resolvedTheme: 'dark' })
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'building',
            phase: 'finalizing',
            tablesDone: 20,
            tablesTotal: 20,
            lastBuildTimestamp: 0,
          },
        },
      })

      render(<StatusBar />)

      const indicator = screen.getByTestId('indexing-indicator')
      expect(screen.getByTestId('indexing-text')).toHaveTextContent('Finalizing 20/20')
      expect(indicator).toHaveAttribute('role', 'progressbar')
      expect(indicator).toHaveAttribute('aria-valuenow', '20')
      expect(indicator).toHaveAttribute('aria-valuemax', '20')
    })

    it('shows "Preparing index..." when phase is null (build just started)', () => {
      useThemeStore.setState({ resolvedTheme: 'dark' })
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'building',
            phase: null,
            tablesDone: 0,
            tablesTotal: 0,
            lastBuildTimestamp: 0,
          },
        },
      })

      render(<StatusBar />)

      expect(screen.getByTestId('indexing-text')).toHaveTextContent('Reading schema...')
    })

    it('uses role="status" (not "progressbar") during loading_schema phase', () => {
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'building',
            phase: 'loading_schema',
            tablesDone: 4,
            tablesTotal: 0,
            lastBuildTimestamp: 0,
          },
        },
      })

      render(<StatusBar />)

      const indicator = screen.getByTestId('indexing-indicator')
      expect(indicator).toHaveAttribute('role', 'status')
      expect(indicator).not.toHaveAttribute('aria-valuenow')
    })

    it('does not show any indicator when status is not_configured or no index state exists', () => {
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'not_configured',
            phase: null,
            tablesDone: 0,
            tablesTotal: 0,
            lastBuildTimestamp: 0,
          },
        },
      })

      render(<StatusBar />)
      expect(screen.queryByTestId('indexing-indicator')).not.toBeInTheDocument()
      expect(screen.queryByTestId('indexing-ready')).not.toBeInTheDocument()
      expect(screen.queryByTestId('indexing-error')).not.toBeInTheDocument()

      act(() => {
        useSchemaIndexStore.setState({ connections: {} })
      })
      expect(screen.queryByTestId('indexing-indicator')).not.toBeInTheDocument()
      expect(screen.queryByTestId('indexing-ready')).not.toBeInTheDocument()
      expect(screen.queryByTestId('indexing-error')).not.toBeInTheDocument()
    })

    it('has correct ARIA attributes when building', () => {
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'building',
            phase: 'embedding',
            tablesDone: 7,
            tablesTotal: 15,
            lastBuildTimestamp: 0,
          },
        },
      })

      render(<StatusBar />)

      const indicator = screen.getByTestId('indexing-indicator')
      expect(indicator).toHaveAttribute('role', 'progressbar')
      expect(indicator).toHaveAttribute('aria-valuenow', '7')
      expect(indicator).toHaveAttribute('aria-valuemin', '0')
      expect(indicator).toHaveAttribute('aria-valuemax', '15')
      expect(indicator).toHaveAttribute('aria-valuetext', 'Schema indexing progress: 7 of 15')
    })

    it('has aria-live="polite" region', () => {
      setupActiveConnection()
      useSchemaIndexStore.setState({
        connections: {
          [TEST_CONNECTION_ID]: {
            status: 'building',
            phase: 'embedding',
            tablesDone: 1,
            tablesTotal: 5,
            lastBuildTimestamp: 0,
          },
        },
      })

      render(<StatusBar />)

      const liveRegion = screen.getByTestId('indexing-indicator').parentElement
      expect(liveRegion).toHaveAttribute('aria-live', 'polite')
    })
  })
})
