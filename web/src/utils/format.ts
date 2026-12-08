/**
 * Formats an ISO timestamp as a short relative age (e.g. "5s ago", "2m 10s ago").
 */
export function formatRelativeAge(
  isoTimestamp: string,
  localNowMs: number,
  serverOffsetMs = 0,
): string {
  const serverNowMs = localNowMs + serverOffsetMs
  const ageSeconds = Math.max(
    0,
    Math.floor((serverNowMs - Date.parse(isoTimestamp)) / 1000),
  )

  if (ageSeconds < 60) {
    return `${ageSeconds}s ago`
  }

  const minutes = Math.floor(ageSeconds / 60)
  const seconds = ageSeconds % 60
  if (minutes < 60) {
    return seconds === 0 ? `${minutes}m ago` : `${minutes}m ${seconds}s ago`
  }

  const hours = Math.floor(minutes / 60)
  const remMinutes = minutes % 60
  return remMinutes === 0 ? `${hours}h ago` : `${hours}h ${remMinutes}m ago`
}

export function formatTime(isoTimestamp: string): string {
  const date = new Date(isoTimestamp)
  if (Number.isNaN(date.getTime())) {
    return '—'
  }
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}
