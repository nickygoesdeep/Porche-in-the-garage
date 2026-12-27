import { useState } from 'react'

/** Honest about it: the address is right, but there is nothing useful behind it yet. */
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
        <strong>This isn't switched on yet.</strong> Once it is, add a custom connector in Claude or ChatGPT and paste this address. You'll be brought here to
        choose what it may do, and until you say yes it sees nothing.
      </p>
      <p className="address">{address}</p>
      <button className="button outline" onClick={() => void copy()}>
        Copy the address
      </button>
      <p role="status">{said}</p>
    </div>
  )
}
