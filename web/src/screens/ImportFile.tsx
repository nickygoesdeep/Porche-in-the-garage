import { useState, type ChangeEvent, type ReactNode } from 'react'
import { isTracked } from '../../../core/src/ledger.js'
import { accountsInOrder } from '../../../core/src/listOrder.js'
import { useApp } from '../lib/app.js'
import { isTooBig, MAX_ROWS, readBankFile, TOO_BIG } from '../lib/bankFile.js'
import { useImportData } from '../lib/useImportData.js'
import { linkTo } from '../lib/useRoute.js'
import { BackLink } from '../ui/BackLink.js'
import { SelectField } from '../ui/fields.js'
import { Icon } from '../ui/Icon.js'
import { Notices } from '../ui/Notices.js'
import { Title } from '../ui/Title.js'
import { Preview } from './import/Preview.js'

interface Chosen {
  /** Tells one choice of file from the next. */
  id: number
  name: string
  read: ReturnType<typeof readBankFile> | null
}

/** Brings in a file from a bank. It is read here, on the device; only the rows they choose are ever sent. */
export function ImportFile() {
  const { ledger } = useApp().data
  const accounts = accountsInOrder(ledger.accounts).filter((a) => !a.archived && !isTracked(a.kind))
  const [accountId, setAccount] = useState(accounts.length === 1 ? accounts[0]!.id : '')
  const [file, setFile] = useState<Chosen | null>(null)
  const [started, setStarted] = useState<string | null>(null)
  const { ready, isFresh, failed, retry } = useImportData(accountId)
  const account = accounts.find((a) => a.id === accountId)

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0]
    if (!chosen) return
    const id = (file?.id ?? 0) + 1
    setFile({ id, name: chosen.name, read: null })
    const read = isTooBig(chosen.size)
      ? { problem: TOO_BIG }
      : await chosen.arrayBuffer().then(
          (buffer) => readBankFile(new Uint8Array(buffer)),
          (error: unknown) => {
            console.warn('could not read a file', error instanceof Error ? error.name : 'unknown')
            return { problem: "That file couldn't be read. Choose it again." }
          },
        )
    setFile((now) => (now?.id === id ? { ...now, read } : now))
  }

  if (accounts.length === 0) {
    return (
      <Page>
        <div className="card">
          <p>Add a checking, savings, cash or card account first. Bank files go into one of those.</p>
          <a {...linkTo('/accounts')} className="button outline">
            Add an account
          </a>
        </div>
      </Page>
    )
  }
  const read = file?.read
  // A preview starts only from what is there now. Once started it stays, whatever loads again behind it.
  const wanted = read && 'text' in read && account ? `${account.id} ${file.id}` : null
  if (wanted && isFresh && started !== wanted) setStarted(wanted)
  const isStarted = wanted !== null && started === wanted
  return (
    <Page lead="Download a CSV file from your bank's site, then choose it here. It's read on this device, and you see everything before it's saved.">
      <section className="card" aria-label="What to import">
        <div className="field-row">
          <SelectField label="Which account is it from?" value={accountId} onChange={setAccount}>
            {accountId === '' && <option value="">Choose an account</option>}
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </SelectField>
          <div className="field">
            <label htmlFor="bank-file" id="bank-file-label">
              Bank file (CSV)
            </label>
            <div className="file-choice">
              {/* The browser's own button can't be drawn like ours, so the field is inside this one. */}
              <label className="button outline">
                <span id="bank-file-choose">Choose a file</span>
                <input
                  id="bank-file"
                  type="file"
                  accept=".csv,.txt,.tsv,text/csv,text/plain"
                  aria-labelledby="bank-file-label bank-file-choose"
                  aria-describedby="bank-file-hint"
                  onClick={(event) => (event.currentTarget.value = '')}
                  onChange={(event) => void choose(event)}
                />
              </label>
              {file && <span>{file.name}</span>}
            </div>
            <p id="bank-file-hint" className="hint">
              Up to {MAX_ROWS.toLocaleString('en-US')} rows or 5 MB.
            </p>
          </div>
        </div>
        {read && 'problem' in read && (
          <p role="alert" className="warning">
            <Icon name="warning" />
            <span>{read.problem}</span>
          </p>
        )}
        {read && 'text' in read && !account && <p role="status">Now choose the account it's from.</p>}
        {file && !read && <p role="status">Reading...</p>}
        {read && 'text' in read && account && !isStarted && !failed && <p role="status">Checking what's there already...</p>}
        {account && failed && (
          <>
            <p role="alert" className="warning">
              <Icon name="warning" />
              <span>We couldn't check what's already in {account.name}, so nothing can be imported yet.</span>
            </p>
            <button className="button outline" onClick={retry}>
              Try again
            </button>
          </>
        )}
      </section>
      {read && 'text' in read && account && ready && isStarted && (
        <Preview key={started} account={account} text={read.text} guessedEncoding={read.guessedEncoding} ready={ready} blocked={failed} />
      )}
    </Page>
  )
}

const Page = ({ lead, children }: { lead?: string; children: ReactNode }) => (
  <div className="column narrow">
    <BackLink to="/activity">Activity</BackLink>
    <Title>Import a bank file</Title>
    {lead && <p className="lead">{lead}</p>}
    <Notices />
    {children}
  </div>
)
