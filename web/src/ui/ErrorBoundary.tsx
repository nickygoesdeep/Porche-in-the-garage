import { Component, type ReactNode } from 'react'
import { Problem } from './Problem.js'

/** Shown in place of a blank page when a screen breaks. `main.tsx` records the error. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }

  static getDerivedStateFromError() {
    return { broken: true }
  }

  render() {
    if (!this.state.broken) return this.props.children
    return (
      <main className="page narrow">
        <h1 className="title">This screen stopped working</h1>
        <div className="card">
          <Problem>Something went wrong showing this page. Reload to see where things stand.</Problem>
          <button className="button" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </main>
    )
  }
}
