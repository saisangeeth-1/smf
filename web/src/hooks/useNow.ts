import { useEffect, useState } from 'react'

/**
 * Returns the current epoch timestamp in ms, updated every `intervalMs`.
 */
export function useNow(intervalMs = 1000): number {
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    const id = setInterval(() => {
      setNowMs(Date.now())
    }, intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])

  return nowMs
}
