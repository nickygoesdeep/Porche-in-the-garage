import { useMemo, useState } from 'react'
import { parseCsv, readHeaders, type CsvMap } from '../../../../core/src/csv.js'
import { looksSwapped, totalsOf } from '../../../../core/src/importRows.js'
import type { Account, Ledger } from '../../../../core/src/types.js'
import { importTxns } from '../../../../data/writes.js'
import { useApp } from '../../lib/app.js'
import { chooseColumns, hasOneSign, isDateUnclear, missingColumns, swapDirections, type Columns } from '../../lib/bankFile.js'
import { planImport } from '../../lib/importPlan.js'
import { count } from '../../lib/signed.js'
import type { ImportData } from '../../lib/useImportData.js'
import { usePanel } from '../../lib/usePanel.js'
import { useSave } from '../../lib/useSave.js'
import { RadioField } from '../../ui/fields.js'
import { Form } from '../../ui/Form.js'
import { Icon } from '../../ui/Icon.js'
import { ColumnChoices, DateFormat } from './ColumnChoices.js'
import { FileSummary } from './FileSummary.js'
import { Imported } from './Imported.js'
import { PlanSummary } from './PlanSummary.js'
import { lineName, RefusedRows } from './RefusedRows.js'
import { RowChoices } from './RowChoices.js'

interface Props {
  account: Account
  text: string
  guessedEncoding: boolean
  ready: ImportData
  /** What's there already couldn't be checked just now. */
  blocked: boolean
}

const NOTHING_READ = { rows: [], errors: [] }

/** Shows what a file will add before any of it is saved, saves it in one go, and then shows what it did. */
export function Preview({ account, text, guessedEncoding, ready, blocked }: Props) {
  const { db, data, today } = useApp()
  const { ledger } = data
  const save = useSave()
  const byHand = usePanel<string>()
  const [columns, setColumns] = useState<Columns>(() => chooseColumns(text, ready.map))
  /** What all-positive amounts are. Last time's answer stands if it was that they are purchases. */
  const [oneSign, setOneSign] = useState<'purchases' | 'deposits' | null>(() => (columns.flipSign ? 'purchases' : null))
  const [extra, setExtra] = useState<Set<string>>(new Set())
  const [added, setAdded] = useState<Set<number>>(new Set())
  const [tried, setTried] = useState(false)
  const [done, setDone] = useState<{ key: string; before: Ledger } | null>(null)
  const [undone, setUndone] = useState(false)

  const missing = missingColumns(columns)
  const isReady = missing.length === 0
  const map = useMemo(() => (isReady ? ({ flipSign: false, ...columns } as CsvMap) : null), [isReady, columns])
  const headers = useMemo(() => [...new Set(readHeaders(text))], [text])
  const read = useMemo(() => (map ? parseCsv(text, map, account.id) : NOTHING_READ), [text, map, account.id])
  const isUnclear = useMemo(() => map !== null && isDateUnclear(text, map), [text, map])
  const plan = useMemo(() => planImport(ledger, account, read.rows, ready.taken, extra, today), [ledger, account, read, ready, extra, today])
  const totals = totalsOf(read.rows)
  const asksSign = map !== null && hasOneSign(map, read.rows)
  const knowsWay = !asksSign || oneSign !== null
  const swapped = map && swapDirections(map)

  const change = (next: Columns) => {
    setColumns(next)
    setExtra(new Set())
    setTried(false)
  }
  const changeColumns = (next: Columns) => {
    change(next)
    setOneSign(null)
  }
  function submit(): boolean {
    setTried(true)
    if (!map || !knowsWay) return false
    let used = ''
    setUndone(false)
    void save
      .run((key) => {
        used = key
        return importTxns(db, account.id, plan.rows, map, key)
      })
      .then((saved) => saved && setDone({ key: used, before: ledger }))
    return true
  }

  /** A refused row is being added by hand. Its button is the filled one then. */
  const isByHand = read.errors.some(({ line }) => byHand.open === lineName(line))

  const refused = (
    <RefusedRows
      // So that it is the same one before and after the import, with what was typed in it.
      key="refused"
      errors={read.errors}
      text={text}
      accountId={account.id}
      panel={byHand}
      added={added}
      onAdded={(line) => setAdded((now) => new Set(now).add(line))}
    />
  )
  if (done) {
    return (
      <>
        <Imported
          key={done.key}
          account={account}
          batchKey={done.key}
          before={done.before}
          quiet={isByHand}
          onUndone={() => {
            setDone(null)
            setUndone(true)
            document.querySelector('h1')?.focus()
          }}
        />
        {refused}
      </>
    )
  }
  return (
    <>
      <p role="status" className="words good">
        {undone && (
          <>
            <Icon name="check" />
            <span>The import was undone. Nothing from this file is saved.</span>
          </>
        )}
      </p>
      {guessedEncoding && (
        <div className="card">
          <p className="words note">
            <Icon name="note" />
            <span>This file is in an older format. Check that names with accents or symbols look right below.</span>
          </p>
        </div>
      )}
      <ColumnChoices headers={headers} columns={columns} missing={missing} onChange={changeColumns} />
      {map && read.rows.length === 0 && (
        <div className="card">
          <p role="alert" className="warning">
            <Icon name="warning" />
            <span>No transactions could be read with these columns. Try choosing others.</span>
          </p>
        </div>
      )}
      {map && totals && (
        <Form
          save={save}
          submit={plan.rows.length === 0 ? 'Nothing new to import' : `Import ${count(plan.rows.length, 'transaction')}`}
          onSubmit={submit}
          quiet={isByHand}
          disabled={blocked || plan.rows.length === 0}
        >
          <FileSummary rows={read.rows} totals={totals} knowsWay={knowsWay}>
            {asksSign ? (
              <RadioField
                legend="Every amount in this file is positive. What are they?"
                options={[
                  { value: 'purchases', label: 'Purchases', hint: 'Money that went out.' },
                  { value: 'deposits', label: 'Deposits', hint: 'Money that came in.' },
                ]}
                value={oneSign}
                onChange={(answer) => {
                  setOneSign(answer)
                  change({ ...columns, flipSign: answer === 'purchases' })
                }}
                error={tried && !oneSign ? 'Choose one, so that the money goes the right way.' : undefined}
              />
            ) : (
              <>
                {looksSwapped(read.rows, account.kind) && (
                  <p className="words note">
                    <Icon name="note" />
                    <span>Most of this is money in, which is unusual for a card. In and out may be the wrong way round.</span>
                  </p>
                )}
                {swapped ? (
                  <button type="button" className="button outline" onClick={() => change(swapped)}>
                    Swap money in and out
                  </button>
                ) : (
                  <p className="hint">The "{map.type}" column says which way the money went. If that's wrong, change the columns above.</p>
                )}
              </>
            )}
            <DateFormat value={map.dateFormat} onChange={(dateFormat) => change({ ...columns, dateFormat })} />
            {isUnclear && (
              <p className="words note">
                <Icon name="note" />
                <span>These dates would fit with the day first or the month first. Check one above against your bank.</span>
              </p>
            )}
          </FileSummary>
          <PlanSummary account={account} plan={plan} refused={read.errors.length} knowsWay={knowsWay} />
          <RowChoices plan={plan} extra={extra} knowsWay={knowsWay} onChange={setExtra} />
        </Form>
      )}
      {map && refused}
    </>
  )
}
