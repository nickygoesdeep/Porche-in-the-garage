import { StrictMode, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { APP_NAME } from '../../core/src/config.js'
import { App } from './App.js'
import { Consent } from './screens/Consent.js'
import { Privacy, Terms } from './screens/Legal.js'
import { ErrorBoundary } from './ui/ErrorBoundary.js'
import './theme.css'

document.title = APP_NAME

/** Pages anyone can open. Everything else belongs to the app. */
const PUBLIC: Record<string, ComponentType> = { '/oauth/consent': Consent, '/privacy': Privacy, '/terms': Terms }
const Page = PUBLIC[window.location.pathname] ?? App

const options = {
  // Only the kind of error and which component: a message could quote someone's figures.
  onCaughtError: (error: unknown, { componentStack }: { componentStack?: string | undefined }) =>
    console.error('a screen broke', error instanceof Error ? error.name : 'unknown', componentStack),
}

createRoot(document.getElementById('root')!, options).render(
  <StrictMode>
    <ErrorBoundary>
      <Page />
    </ErrorBoundary>
  </StrictMode>,
)

// Lets the app itself open without a connection. Left out while developing, where it would serve old code.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch((error: unknown) => {
    console.warn('offline opening is not available', error instanceof Error ? error.name : 'unknown')
  })
}
