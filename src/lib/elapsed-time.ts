import {
  hoursToMinutes,
  millisecondsToHours,
  millisecondsToMinutes,
  millisecondsToSeconds,
  milliseconds,
  minutesToSeconds,
  secondsToMinutes,
} from 'date-fns'
import { TWO_DIGIT_WIDTH } from './units'

const ONE_SECOND_MS = milliseconds({ seconds: 1 })
const WHOLE_SECONDS_FROM_MS = milliseconds({ seconds: 10 })
const SHORT_SECONDS_DECIMALS = 1

export interface ElapsedParts {
  hours: number
  minutesOfHour: number
  totalMinutes: number
  secondsOfMinute: number
}

export function elapsedParts(ms: number): ElapsedParts {
  const elapsedMs = Math.max(0, ms)
  const hours = millisecondsToHours(elapsedMs)
  const totalMinutes = millisecondsToMinutes(elapsedMs)
  const totalSeconds = millisecondsToSeconds(elapsedMs)
  return {
    hours: hours,
    minutesOfHour: totalMinutes - hoursToMinutes(hours),
    totalMinutes: totalMinutes,
    secondsOfMinute: totalSeconds - minutesToSeconds(totalMinutes),
  }
}

export function formatElapsedTime(ms: number): string {
  const { hours, minutesOfHour, secondsOfMinute } = elapsedParts(ms)

  if (hours > 0) return `${hours}h ${minutesOfHour}m ${secondsOfMinute}s`
  if (minutesOfHour > 0) return `${minutesOfHour}m ${secondsOfMinute}s`
  return `${secondsOfMinute}s`
}

export function formatElapsedClock(ms: number): string {
  const { totalMinutes, secondsOfMinute } = elapsedParts(ms)
  return `${totalMinutes}:${secondsOfMinute.toString().padStart(TWO_DIGIT_WIDTH, '0')}`
}

interface DurationUnits {
  milliseconds: string
  seconds: string
}

const SPACED_DURATION_UNITS: DurationUnits = { milliseconds: ' ms', seconds: ' s' }

function formatDurationWithUnits(ms: number, units: DurationUnits): string {
  if (ms < ONE_SECOND_MS) return `${ms}${units.milliseconds}`
  return `${(ms / ONE_SECOND_MS).toFixed(1)}${units.seconds}`
}

export function formatSpacedDuration(ms: number): string {
  return formatDurationWithUnits(ms, SPACED_DURATION_UNITS)
}

export function formatTimeLimit(seconds: number): string {
  const minutes = secondsToMinutes(seconds)
  const isWholeMinutes = minutes > 0 && minutesToSeconds(minutes) === seconds
  if (isWholeMinutes) return `${minutes} min`
  return `${seconds}${SPACED_DURATION_UNITS.seconds}`
}

export function formatShortSeconds(ms: number): string {
  if (ms < WHOLE_SECONDS_FROM_MS) {
    return `${(ms / ONE_SECOND_MS).toFixed(SHORT_SECONDS_DECIMALS)}${SPACED_DURATION_UNITS.seconds}`
  }
  return `${millisecondsToSeconds(ms)}${SPACED_DURATION_UNITS.seconds}`
}
