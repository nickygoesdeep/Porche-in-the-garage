import { useEffect, useState, type MouseEvent } from 'react'

const ROUTES = [
  '/', '/give', '/check-in', '/suggestions', '/jobs', '/activity', '/activity/check', '/activity/import', '/activity/imports', '/activity/rules', '/accounts',
  '/settings', '/settings/ai-log', '/settings/delete-account',
] as const
/** A screen's address. Each job has its own under Jobs, and each transaction under Activity. */
export type Route = (typeof ROUTES)[number] | `/jobs/${string}` | `/activity/${string}`

const JOB = /^\/jobs\/([0-9a-f-]{36})$/
const TXN = /^\/activity\/([0-9a-f-]{36})$/

/** The screen the address is for. One that isn't a screen shows Home, so this is never anything but our own. */
export const routeNow = (): Route => {
  const { pathname } = window.location
  return (ROUTES as readonly string[]).includes(pathname) || JOB.test(pathname) || TXN.test(pathname) ? (pathname as Route) : '/'
}

/** The job a route is about, or null. */
export const jobIdIn = (route: Route): string | null => JOB.exec(route)?.[1] ?? null
/** The transaction a route is about, or null. */
export const txnIdIn = (route: Route): string | null => TXN.exec(route)?.[1] ?? null

const MOVED = 'route-moved'

/** Follow this with nothing: every `useRoute` hears about it. */
export function goTo(route: Route): void {
  if (window.location.pathname !== route) window.history.pushState(null, '', route)
  window.dispatchEvent(new Event(MOVED))
}

/** Once something is saved: from the screen that started it to the next, unless they have gone elsewhere meanwhile. */
export function goOn(from: Route, to: Route): void {
  if (routeNow() === from) goTo(to)
}

export function useRoute(): Route {
  const [route, setRoute] = useState(routeNow)
  useEffect(() => {
    const update = () => setRoute(routeNow())
    window.addEventListener('popstate', update)
    window.addEventListener(MOVED, update)
    return () => {
      window.removeEventListener('popstate', update)
      window.removeEventListener(MOVED, update)
    }
  }, [])
  return route
}

/** Props for a link that changes screen without loading the page again. Opening in a new tab still works. */
export const linkTo = (route: Route) => ({
  href: route,
  onClick(event: MouseEvent) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    goTo(route)
  },
})
