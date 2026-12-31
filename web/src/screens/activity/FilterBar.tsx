import { useMemo, useState } from 'react'
import { useApp } from '../../lib/app.js'
import { formatMonth } from '../../lib/formatMonth.js'
import { monthsOf, NO_FILTERS, NO_JOB, type Filters } from '../../../../core/src/activityList.js'
import { accountsInOrder, jobsInOrder } from '../../../../core/src/listOrder.js'
import { useIsWide } from '../../lib/useIsWide.js'
import { CheckField, SelectField, TextField } from '../../ui/fields.js'

/** Search, and what to narrow the list down to. Where there is only one column the choices open when asked for. */
export function FilterBar({ filters, onChange }: { filters: Filters; onChange: (filters: Filters) => void }) {
  const { data, today } = useApp()
  const { ledger } = data
  const isWide = useIsWide()
  const [open, setOpen] = useState(false)
  const months = useMemo(() => monthsOf(ledger.txns), [ledger.txns])
  const change = (part: Partial<Filters>) => onChange({ ...filters, ...part })
  const inUse = [filters.account, filters.job, filters.month].filter(Boolean).length + (filters.onlyNeedsJob ? 1 : 0)
  const archived = (is: boolean) => (is ? ' (archived)' : '')
  return (
    <div className="filter-bar" role="search" aria-label="Transactions">
      <div className="search-row">
        <TextField label="Search" hideLabel icon="search" placeholder="Search" value={filters.search} onChange={(search) => change({ search })} />
        {!isWide && (
          <button className="button outline" aria-expanded={open} onClick={() => setOpen(!open)}>
            {inUse > 0 ? `Filters (${inUse} on)` : 'Filters'}
          </button>
        )}
      </div>
      {(isWide || open) && (
        <div className={isWide ? 'filters' : 'filters card'}>
          <SelectField label="Account" hideLabel={isWide} value={filters.account} onChange={(account) => change({ account })}>
            <option value="">All accounts</option>
            {accountsInOrder(ledger.accounts).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
                {archived(a.archived)}
              </option>
            ))}
          </SelectField>
          <SelectField label="Job" hideLabel={isWide} value={filters.job} onChange={(job) => change({ job })}>
            <option value="">All jobs</option>
            <option value={NO_JOB}>No job yet</option>
            {jobsInOrder(ledger.jobs).map((j) => (
              <option key={j.id} value={j.id}>
                {j.name}
                {archived(j.archived)}
              </option>
            ))}
          </SelectField>
          <SelectField label="Month" hideLabel={isWide} value={filters.month} onChange={(month) => change({ month })}>
            <option value="">All months</option>
            {months.map((month) => (
              <option key={month} value={month}>
                {formatMonth(month, today)}
              </option>
            ))}
          </SelectField>
          <CheckField label="Needs a job" checked={filters.onlyNeedsJob} onChange={(onlyNeedsJob) => change({ onlyNeedsJob })} />
        </div>
      )}
      {(inUse > 0 || filters.search !== '') && (
        <button className="button text" onClick={() => onChange(NO_FILTERS)}>
          Clear search and filters
        </button>
      )}
    </div>
  )
}
