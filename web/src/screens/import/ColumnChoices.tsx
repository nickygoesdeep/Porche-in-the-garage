import { useState } from 'react'
import type { CsvMap } from '../../../../core/src/csv.js'
import type { Columns, missingColumns } from '../../lib/bankFile.js'
import { RadioField, SelectField } from '../../ui/fields.js'
import { Icon } from '../../ui/Icon.js'

const FORMATS: Record<CsvMap['dateFormat'], string> = {
  MDY: 'Month first (12/31/2026)',
  DMY: 'Day first (31/12/2026)',
  YMD: 'Year first (2026-12-31)',
}

/** How the file writes its dates. */
export const DateFormat = ({ value, onChange }: { value: CsvMap['dateFormat'] | undefined; onChange: (format: CsvMap['dateFormat']) => void }) => (
  <SelectField label="How are the dates written?" value={value ?? ''} onChange={(format) => onChange(format as CsvMap['dateFormat'])}>
    {value === undefined && <option value="">Choose one</option>}
    {Object.entries(FORMATS).map(([format, name]) => (
      <option key={format} value={format}>
        {name}
      </option>
    ))}
  </SelectField>
)

interface Props {
  headers: string[]
  columns: Columns
  missing: ReturnType<typeof missingColumns>
  onChange: (columns: Columns) => void
}

type Name = 'date' | 'description' | 'amount' | 'debit' | 'credit' | 'type'

/** Which column is which. Open from the start when the guess isn't enough. */
export function ColumnChoices({ headers, columns, missing, onChange }: Props) {
  const [open, setOpen] = useState(missing.length > 0)
  const [style, setStyle] = useState<'one' | 'two'>(columns.debit !== undefined || columns.credit !== undefined ? 'two' : 'one')
  const isOpen = open || missing.length > 0

  const choose = (name: Name, header: string) => {
    const { [name]: _, ...others } = columns
    onChange(header === '' ? others : { ...others, [name]: header })
  }
  const changeStyle = (next: 'one' | 'two') => {
    setStyle(next)
    const { amount: _, debit: __, credit: ___, type: ____, ...others } = columns
    onChange(others)
  }
  const column = (name: Name, label: string, none: string) => (
    <SelectField label={label} value={columns[name] ?? ''} onChange={(header) => choose(name, header)}>
      <option value="">{none}</option>
      {headers.map((header) => (
        <option key={header} value={header}>
          {header}
        </option>
      ))}
    </SelectField>
  )

  if (!isOpen) {
    return (
      <button className="button text" onClick={() => setOpen(true)}>
        Change which columns are used
      </button>
    )
  }
  return (
    <section className="card" aria-labelledby="columns">
      <h2 id="columns">Which column is which?</h2>
      {missing.length > 0 && (
        <p role="status" className="warning">
          <Icon name="warning" />
          <span>{missing.includes('dateFormat') && missing.length === 1 ? 'The dates are written in more than one way. Choose the usual one.' : "We couldn't tell from this file. Choose what's missing."}</span>
        </p>
      )}
      <div className="field-row">
        {column('date', 'Date', 'Choose a column')}
        {column('description', 'Description', 'Choose a column')}
      </div>
      <RadioField
        legend="How does it show amounts?"
        options={[
          { value: 'one', label: 'In one column' },
          { value: 'two', label: 'Money out and money in have a column each' },
        ]}
        value={style}
        onChange={changeStyle}
      />
      <div className="field-row">
        {style === 'one' ? (
          <>
            {column('amount', 'Amount', 'Choose a column')}
            {columns.amount !== undefined && column('type', 'Says debit or credit', 'No such column')}
          </>
        ) : (
          <>
            {column('debit', 'Money out', 'Choose a column')}
            {column('credit', 'Money in', 'Choose a column')}
          </>
        )}
      </div>
      {missing.includes('dateFormat') && <DateFormat value={columns.dateFormat} onChange={(dateFormat) => onChange({ ...columns, dateFormat })} />}
      {missing.length === 0 && (
        <button className="button text" onClick={() => setOpen(false)}>
          Done with columns
        </button>
      )}
    </section>
  )
}
