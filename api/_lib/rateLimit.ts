const WINDOW_MS = 60_000

interface Limits {
  /** Calls allowed in any 60 seconds. */
  most?: number
  /** How many callers are remembered. Past that, the one quiet the longest is forgotten. */
  mostCallers?: number
  now?: () => number
}

/**
 * Counts calls by caller, and says null for one that may go ahead or how many seconds to wait. A refused call isn't
 * counted. The counts are in this instance's memory: Vercel can run several at once, and each counts for itself. So it
 * stops an AI caught in a loop, and is no exact limit or defence against an attack.
 */
export function rateLimiter({ most = 60, mostCallers = 5_000, now = Date.now }: Limits = {}): (caller: string, calls?: number) => number | null {
  const callers = new Map<string, number[]>()
  return (caller, calls = 1) => {
    const time = now()
    const recent = (callers.get(caller) ?? []).filter((at) => at > time - WINDOW_MS)
    // A Map keeps the order things were put in, so putting it back makes it the latest.
    callers.delete(caller)
    callers.set(caller, recent)
    if (callers.size > mostCallers) callers.delete(callers.keys().next().value!)

    const over = recent.length + calls - most
    if (over <= 0) {
      for (let i = 0; i < calls; i++) recent.push(time)
      return null
    }
    // Once this many of the oldest have left the window there is room. More than fit at all never will, so say a whole minute.
    const leaves = recent[over - 1] ?? time
    return Math.max(1, Math.ceil((leaves + WINDOW_MS - time) / 1000))
  }
}
