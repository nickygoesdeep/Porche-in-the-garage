import { useEffect, useState, type MouseEvent } from 'react'

export type Route = '/' | '/jobs' | '/activity' | '/accounts' | '/settings'
const ROUTES: readonly string[] = ['/', '/jobs', '/activity', '/accounts', '/settings'] satisfies Route[]

/** An address that isn't a screen shows Home. */
const current = (): Route => {
  const { pathname } = window.location
  return ROUTES.includes(pathname) ? (pathname as Route) : '/'
}

const MOVED = 'route-moved'

/** Follow this with nothing: every `useRoute` hears about it. */
export function goTo(route: Route): void {
  if (window.location.pathname !== route) window.history.pushState(null, '', route)
  window.dispatchEvent(new Event(MOVED))
}

export function useRoute(): Route {
  const [route, setRoute] = useState(current)
  useEffect(() => {
    const update = () => setRoute(current())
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
