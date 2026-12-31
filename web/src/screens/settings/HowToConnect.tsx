import { useState } from 'react'

/** The address to give an AI's app, and what happens then. */
export function HowToConnect() {
  const address = `${window.location.origin}/api/mcp`
  const [said, setSaid] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(address)
      setSaid('Copied.')
    } catch (error) {
      console.warn('could not copy', error instanceof Error ? error.name : 'unknown')
      setSaid("It couldn't be copied. Select the address and copy it yourself.")
    }
  }
  return (
    <div className="changes">
      <h3>How to connect one</h3>
      <p>
        In Claude, add a custom connector and paste this address. You will be brought here to choose what it may do, and until you say yes it sees nothing.
        ChatGPT needs a plan that allows custom connectors.
      </p>
      <p className="address">{address}</p>
      <button className="button text start-line" onClick={() => void copy()}>
        Copy the address
      </button>
      <p role="status" className="hint">{said}</p>
    </div>
  )
}
