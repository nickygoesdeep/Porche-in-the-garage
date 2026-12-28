import { useEffect, useState } from 'react'

/** The timezone this device is set to. */
export const deviceTimezone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone

/** The same, kept right for an app left open on a journey. */
export function useDeviceTimezone(): string {
  const [timezone, setTimezone] = useState(deviceTimezone)
  useEffect(() => {
    const check = () => setTimezone(deviceTimezone())
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [])
  return timezone
}

/** "America/Indiana/Knox" as "Knox, Indiana". */
export function timezoneName(timezone: string): string {
  const [region, ...places] = timezone.replaceAll('_', ' ').split('/')
  return places.toReversed().join(', ') || region!
}

/** Every timezone the browser knows, by part of the world, with any of `also` it doesn't list, since names change. */
export function timezoneGroups(also: string[]): { region: string; timezones: string[] }[] {
  const groups = new Map<string, string[]>()
  for (const timezone of new Set([...Intl.supportedValuesOf('timeZone'), ...also])) {
    const region = timezone.includes('/') ? timezone.split('/')[0]! : 'Other'
    groups.set(region, [...(groups.get(region) ?? []), timezone])
  }
  return [...groups]
    .map(([region, timezones]) => ({ region, timezones: timezones.toSorted((a, b) => timezoneName(a).localeCompare(timezoneName(b))) }))
    .toSorted((a, b) => a.region.localeCompare(b.region))
}

/** "9:30 AM", there. */
export const clockIn = (timezone: string, now: Date): string =>
  now.toLocaleTimeString('en-US', { timeZone: timezone, hour: 'numeric', minute: '2-digit' })

const WEEK = 7 * 86_400_000

/**
 * Whether two timezones have the same day and time all through the coming year. One place can have two names, and
 * offering to change between those would be a question about nothing.
 */
export function isSameClock(a: string, b: string, now: Date): boolean {
  if (a === b) return true
  const at = (timezone: string) => new Intl.DateTimeFormat('en-US', { timeZone: timezone, dateStyle: 'short', timeStyle: 'short' })
  const [one, other] = [at(a), at(b)]
  return Array.from({ length: 53 }, (_, week) => new Date(now.getTime() + week * WEEK)).every((time) => one.format(time) === other.format(time))
}
