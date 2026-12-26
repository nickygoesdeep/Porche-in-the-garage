import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { APP_NAME } from '../../core/src/config.js'
import { Consent } from './screens/Consent.js'

document.title = APP_NAME

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {window.location.pathname === '/oauth/consent' ? (
      <Consent />
    ) : (
      <main>
        <h1>{APP_NAME}</h1>
        <p>Coming soon.</p>
      </main>
    )}
  </StrictMode>,
)
