import { Component, type ReactNode } from 'react'
import { Icon } from './Icon.js'

/** Shown in place of a blank page when a screen breaks. `main.tsx` records the error. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }

  static getDerivedStateFromError() {
    return { broken: true }
  }

  render() {
    if (!this.state.broken) return this.props.children
    return (
      <main className="page">
        <h1 className="title">This screen stopped working</h1>
        <p role="alert" className="warning">
          <Icon name="warning" />
          <span>Something went wrong showing this page. Reload to see where things stand.</span>
        </p>
        <button className="button" onClick={() => window.location.reload()}>
          Reload
        </button>
      </main>
    )
  }
}
