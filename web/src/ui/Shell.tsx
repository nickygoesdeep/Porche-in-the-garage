import type { ReactNode } from 'react'
import { APP_NAME } from '../../../core/src/config.js'
import { linkTo, type Route } from '../lib/useRoute.js'
import { CheckinBanner } from './CheckinBanner.js'
import { Icon, type IconName } from './Icon.js'

const TABS: { route: Route; name: string; icon: IconName }[] = [
  { route: '/', name: 'Home', icon: 'home' },
  { route: '/jobs', name: 'Jobs', icon: 'jobs' },
  { route: '/activity', name: 'Activity', icon: 'activity' },
  { route: '/accounts', name: 'Accounts', icon: 'accounts' },
  // On a phone, Settings opens from Home instead.
  { route: '/settings', name: 'Settings', icon: 'settings' },
]

/** The tab a screen belongs to. */
const tabOf = (route: Route): Route => {
  if (route.startsWith('/jobs/')) return '/jobs'
  if (route.startsWith('/activity/')) return '/activity'
  if (route.startsWith('/settings/')) return '/settings'
  return route === '/give' || route === '/suggestions' ? '/' : route
}

/** Four tabs along the bottom of a phone, or a rail down the side from 900 wide. */
export function Shell({ route, notice, children }: { route: Route; notice: ReactNode; children: ReactNode }) {
  return (
    <div className="shell">
      <nav aria-label="Main">
        <p className="brand">{APP_NAME}</p>
        {TABS.map((tab) => (
          <a
            key={tab.route}
            {...linkTo(tab.route)}
            className={tab.route === '/settings' ? 'tab rail-only' : 'tab'}
            aria-current={tab.route === tabOf(route) ? (tab.route === route ? 'page' : 'true') : undefined}
          >
            <Icon name={tab.icon} />
            {tab.name}
          </a>
        ))}
      </nav>
      <main className="page">
        {notice}
        {route !== '/' && <CheckinBanner />}
        {children}
      </main>
    </div>
  )
}
