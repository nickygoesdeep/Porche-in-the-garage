import { useState } from 'react'
import { APP_NAME } from '../../../../core/src/config.js'
import { exportRows } from '../../../../data/exportRows.js'
import { LoadError } from '../../../../data/loadLedger.js'
import type { AccountTools } from '../../lib/accountTools.js'
import { download } from '../../lib/download.js'
import { CSV_TABLES, exportJson, transactionsCsv } from '../../lib/exportFiles.js'
import { Icon } from '../../ui/Icon.js'
import { Problem } from '../../ui/Problem.js'

/** Files of the person's own data, put together on this device. All of it or none. */
export function ExportMoney({ tools: { db, isOffline, today } }: { tools: AccountTools }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle')

  async function make(what: 'everything' | 'transactions') {
    setState('busy')
    try {
      const name = `${APP_NAME.toLowerCase()}-${what}-${today}`
      if (what === 'everything') download(`${name}.json`, 'application/json', exportJson(await exportRows(db), new Date()))
      else download(`${name}.csv`, 'text/csv', transactionsCsv(await exportRows(db, CSV_TABLES)))
      setState('done')
    } catch (error) {
      console.warn('no export was made', error instanceof LoadError ? error.code : 'unexpected')
      setState('failed')
    }
  }

  const isOff = state === 'busy' || isOffline
  return (
    <>
      <p>Download a copy to keep. One file has everything the app stores about your money. The other has just your transactions, for a spreadsheet.</p>
      <div className="near">
        <div className="actions even">
          <button className="button outline" disabled={isOff} onClick={() => void make('everything')}>
            Download everything
          </button>
          <button className="button outline" disabled={isOff} onClick={() => void make('transactions')}>
            Download transactions
          </button>
        </div>
        <p className="hint">Anyone who opens these files can read them, so keep them somewhere safe.</p>
      </div>
      {isOffline && <p className="hint">You're offline, so there's nothing to download from.</p>}
      <p role="status" className={state === 'done' ? 'words good' : undefined}>
        {state === 'busy' && 'Putting your file together...'}
        {state === 'done' && (
          <>
            <Icon name="check" />
            <span>Your file is ready.</span>
          </>
        )}
      </p>
      {state === 'failed' && <Problem>Not all of it could be read at once, so no file was made. Try again.</Problem>}
    </>
  )
}
