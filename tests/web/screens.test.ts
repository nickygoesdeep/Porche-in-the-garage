import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Ledger } from '../../core/src/types.js'
import { emptyJobFields, readJobFields } from '../../web/src/lib/jobFields.js'
import { freeMoneyTitle, moneyBlocks } from '../../web/src/lib/moneyBlocks.js'
import { starterJobs } from '../../web/src/lib/starterJobs.js'
import { ACCESS_OPTIONS, NEVER } from '../../web/src/lib/accessWords.js'
import type { AccountTools } from '../../web/src/lib/accountTools.js'
import { DeleteAccount } from '../../web/src/screens/DeleteAccount.js'
import { Landing } from '../../web/src/screens/Landing.js'
import { Privacy, Terms } from '../../web/src/screens/Legal.js'
import { account, assign, job, jobTxn, usd } from '../core/build.js'

const ledger = (over: Partial<Ledger>): Ledger => ({ accounts: [], snapshots: [], txns: [], jobs: [], assignments: [], ...over })
const checking = account('checking', 'checking', usd(1000))

it('the landing page says so when no database is set up', () => {
  const page = renderToStaticMarkup(createElement(Landing, { db: null, error: null }))
  expect(page).toContain('Sign-in is not set up on this site yet.')
  expect(page).not.toContain('Continue with Google')
})

it('the front page says what it is for once, in its headline', () => {
  const page = renderToStaticMarkup(createElement(Landing, { db: null, error: null }))
  expect(page).toMatch(/<h1[^>]*>Know what your money is for<\/h1>/)
  expect(page).toContain('Find what&#x27;s still free, and check in once a week for about three minutes.')
  expect(page).not.toContain('See what your money is for')
  // Its links are there once, wherever they are put.
  expect(page.match(/href="\/privacy"/g)).toHaveLength(1)
  expect(renderToStaticMarkup(createElement(Terms))).toContain('and to give your money jobs.')
})

it('the privacy policy names what is kept without being typed in, and what outlives a disconnected AI', () => {
  const page = renderToStaticMarkup(createElement(Privacy))
  expect(page).toContain('how the columns of its bank files are laid out')
  expect(page).toContain('a random number for your calendar reminder')
  expect(page).toMatch(/This stays after you disconnect it.+until you delete your account/)
})

it('the privacy policy says what becomes of what an AI suggests', () => {
  const page = renderToStaticMarkup(createElement(Privacy))
  expect(page).toMatch(/What an AI suggests, whether or not you approve it/)
  expect(page).toMatch(/If you decline a suggestion, or the AI takes it back, the changes in it are deleted.+its heading and reason.+stay/)
  expect(page).toMatch(/A log of what you approved: each row it changed, as it was before and after/)
  // Neither table is tied to the rows it is about.
  expect(page).toMatch(/even if you delete the purchase or the job it was about/)
  expect(page).toMatch(/holds the AIs you connected, what they suggested and the log of what you approved/)
  expect(page).toMatch(/every row of yours.+what AIs suggested and the log with them/)
  expect(page).toMatch(/Declining or deleting something here, or deleting your account, doesn&#x27;t delete any copy that company has/)
})

it('the terms say that figures from an AI are ones the person approved, and what undoing asks', () => {
  const page = renderToStaticMarkup(createElement(Terms))
  expect(page).toContain('what you type in, bring in, or approve from an AI')
  expect(page).toContain('If you have changed something since, you are asked first what to keep')
})

it('deleting the account names what AIs suggested among what goes', () => {
  const tools = { db: {}, isOffline: false, writer: {}, today: '2026-12-26' } as unknown as AccountTools
  const nothing = () => undefined
  const page = renderToStaticMarkup(createElement(DeleteAccount, { tools, tried: null, onTry: nothing, onNotDeleted: nothing, onDeleted: nothing }))
  expect(page).toContain('what AIs suggested and the log of what you approved')
})

it('the privacy policy names everything kept in the browser, and until when', () => {
  const page = renderToStaticMarkup(createElement(Privacy))
  expect(page).toMatch(/a copy of it, and of AI suggestions waiting for you if they fit, is kept in your browser/)
  expect(page).toMatch(/what you typed in setup but haven&#x27;t saved, and which balances you said match your bank.+until you close the tab or sign out/)
  expect(page).toMatch(/Your answer about this device&#x27;s timezone.+until you sign out/)
})

it('choosing to let an AI suggest says that nothing changes until they approve it, and nowhere that it makes changes', () => {
  const option = ACCESS_OPTIONS.find(({ value }) => value === 'suggest')!
  expect(option.label).toBe('Can look and suggest')
  expect(option.hint).toBe(
    'It can also suggest purchases, new jobs, changes to jobs that are there, a promise, moving money between jobs, and which job a purchase was for. Nothing changes until you approve it here, and you can undo it afterwards, though something you have used or changed since may have to stay.',
  )
  expect(NEVER).toContain("it can't change your money by itself, move real money, finish a check-in")
  for (const screen of [Privacy, Terms]) expect(renderToStaticMarkup(createElement(screen))).not.toMatch(/make\s+changes/)
})

describe('where the money stands', () => {
  it('has a different line for free, placed, over-assigned and no money', () => {
    const jobs = [job('rent')]
    expect(freeMoneyTitle(ledger({ accounts: [checking], jobs }))).toBe('$1,000 has no job yet')
    expect(freeMoneyTitle(ledger({ accounts: [checking], jobs, assignments: [assign(null, 'rent', usd(1000))] }))).toBe('All your money has a job')
    expect(freeMoneyTitle(ledger({ accounts: [checking], jobs, assignments: [assign(null, 'rent', usd(1200))] }))).toBe(
      "You've assigned $200 more than you have",
    )
    expect(freeMoneyTitle(ledger({}))).toBe('No money to give a job yet')
  })

  it('draws only jobs holding money, and names overspent ones apart', () => {
    const l = ledger({
      accounts: [checking],
      jobs: [job('rent'), job('dining'), job('empty')],
      assignments: [assign(null, 'rent', usd(400))],
      txns: [jobTxn('checking', 'dining', usd(-38))],
    })
    const { items, overspent } = moneyBlocks(l)
    expect(items.map((i) => [i.label, i.amount])).toEqual([['rent', usd(400)], ['No job yet', usd(562)]])
    expect(overspent).toMatchObject([{ job: { id: 'dining' }, by: usd(38) }])
  })
})

describe('starter jobs', () => {
  it('offers one for each debt paid over time, and none already there', () => {
    const l = ledger({
      accounts: [account('Visa', 'card', usd(-500), usd(500)), account('Amex', 'card', usd(-500)), account('Car loan', 'loan', usd(-9000))],
      jobs: [job('g', { name: 'Groceries' }), job('d', { name: 'Old card', kind: 'debt', accountId: 'Car loan' })],
    })
    const names = starterJobs(l).map((s) => s.name)
    expect(names).toContain('Visa debt')
    const smiles = { ...account('long', 'card', usd(-10), usd(10)), name: 'a' + '\u{1F600}'.repeat(60) }
    expect(starterJobs({ ...l, accounts: [smiles] }).at(-1)!.name).toBe(`${smiles.name} debt`)
    for (const absent of ['Amex debt', 'Car loan payments', 'Groceries']) expect(names).not.toContain(absent)
  })
})

describe('readJobFields', () => {
  it('leaves out what was left blank and what the kind has no use for', () => {
    const typed = { name: ' Rent ', due: '2026-02-01' }
    expect(readJobFields(emptyJobFields({ ...typed, kind: 'bill', amount: '1,400' }))).toEqual({
      value: { name: 'Rent', kind: 'bill', target: usd(1400), dueDate: '2026-02-01', repeat: 'monthly', accountId: null },
    })
    expect(readJobFields(emptyJobFields(typed))).toMatchObject({ value: { target: null, dueDate: null, repeat: null } })
    expect(readJobFields(emptyJobFields({ amount: 'lots' }))).toEqual({ errors: { name: expect.any(String), amount: expect.any(String) } })
  })
})
