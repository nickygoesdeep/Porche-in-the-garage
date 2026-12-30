import { describe, expect, it } from 'vitest'
import type { AiSuggestion } from '../../data/aiSuggestions.js'
import { answered, around, changed, keptOf, lookAtAll, lookAtEach, toGroups, toItems, type Edits, type Part } from '../../web/src/lib/suggestionGroups.js'
import { account, job, ledger, txn, usd } from '../core/build.js'

const TODAY = '2026-03-10'
const l = ledger({ accounts: [account('Everyday', 'checking', usd(1000))], jobs: [job('Rent')] })
let made = 0
const suggestion = (groupId: string, content: unknown, over: Partial<AiSuggestion> = {}): AiSuggestion => ({
  id: `s${++made}`, clientId: 'c', agent: 'Helper', groupId, groupTitle: null, kind: 'plan', reason: null, content, fingerprint: 'f', state: 'waiting',
  createdAt: `2026-03-10T12:00:${String(made % 60).padStart(2, '0')}Z`, decidedAt: null, ...over,
})
const move = (to: string, amount: number) => ({ type: 'move', from_job_id: null, to_job_id: to, amount })
const add = { type: 'add_job', name: 'Tires', kind: 'goal', target: usd(600) }
const many = (n: number) => Array.from({ length: n }, () => move('Rent', 1))
const groupsOf = (all: AiSuggestion[], opened: string[] = []) => toGroups(toItems(all, new Map()), new Set(opened))

describe('the groups on the page', () => {
  it('keep the order they came in, and put a new job before the money for it', () => {
    const job = suggestion('b', [add])
    const all = [suggestion('a', [move('Rent', 1)]), suggestion('b', [move(job.id, 1)]), job]
    const groups = groupsOf(all)
    expect(groups.map((g) => g.id)).toEqual(['a', 'b'])
    expect(groups[1]!.items.map((i) => i.s.id)).toEqual([job.id, all[1]!.id])
  })

  it('open only as many as can be worked out at once, and those asked for', () => {
    const each = Array.from({ length: 200 }, (_, i) => suggestion(`g${i}`, many(100)))
    const open = (opened?: string[]) => groupsOf(each, opened).filter((g) => g.isOpen).map((g) => g.id)
    expect(open()).toEqual(['g0', 'g1', 'g2', 'g3', 'g4'])
    expect(open(['g150'])).toHaveLength(6)
    expect(groupsOf(Array.from({ length: 30 }, (_, i) => suggestion(`g${i}`, many(1)))).filter((g) => g.isOpen)).toHaveLength(20)
  })

  it('show the first of a large one, and the rest as those are decided', () => {
    const [group] = groupsOf(Array.from({ length: 200 }, () => suggestion('g', many(100))))
    expect([group!.shown.length, group!.items.length, group!.isOpen]).toEqual([5, 200, true])
    expect(groupsOf(Array.from({ length: 21 }, () => suggestion('g', many(1))))[0]!.shown).toHaveLength(20)
    expect(groupsOf(Array.from({ length: 20 }, () => suggestion('g', many(1))))[0]!.shown).toHaveLength(20)
  })
})

describe('looking at suggestions', () => {
  it('finds what may be there already among those kept, as the person has them now', () => {
    const buy = (amount: number) => ({ type: 'add_transaction', account_id: 'Everyday', date: TODAY, amount, description: 'Shop', job_id: null })
    const known = { ...l, txns: [txn('Everyday', -100, { id: 't', date: TODAY })] }
    const s = suggestion('g', [buy(-5), buy(-90)])
    const [first, second] = toItems([s], new Map())[0]!.parts!
    const doubles = (edits: Edits) => around(toItems([s], edits), [], TODAY, known).doubles.get(s.id)
    expect(doubles(new Map())).toBeUndefined()
    const mine = changed(second!, { ...second!.change, amount: -100 } as Part['change'])
    expect([...doubles(new Map([[s.id, [{ ...first!, out: true }, mine]]]))!.keys()]).toEqual([0])
  })

  it('leaves out what the person did, and what this version cannot read', () => {
    const [mine, odd] = [suggestion('g', [move('Rent', 100), move('Rent', 200)]), suggestion('g', [{ type: 'later' }])]
    const [first, second] = toItems([mine], new Map())[0]!.parts!
    const edits: Edits = new Map<string, Part[]>([[mine.id, [{ ...first!, out: true }, second!]]])
    const items = toItems([mine, odd], edits)
    expect(items[1]!.parts).toBeNull()
    expect(keptOf(items[0]!.parts!)).toHaveLength(1)
    const looks = lookAtEach(items, l, around(items, [], TODAY, l))
    expect([...looks.keys()]).toEqual([mine.id])
    expect(looks.get(mine.id)!.worked.freeMoney).toEqual({ from: usd(1000), to: usd(998) })
    expect(lookAtAll(items, l, around(items, [], TODAY, l)).each).toHaveLength(1)
  })

  it('takes the job off a purchase the starting balance includes, and gives it back', () => {
    const buy = { type: 'add_transaction', account_id: 'Everyday', date: TODAY, amount: -100, description: 'Shop', job_id: 'Rent' }
    const [part] = toItems([suggestion('g', [buy])], new Map())[0]!.parts!
    expect(part).toMatchObject({ asks: true, change: { inStart: null, jobId: 'Rent' } })
    const included = answered(part!, true)
    expect(included.change).toMatchObject({ inStart: true, jobId: null })
    expect(answered(included, false).change).toMatchObject({ inStart: false, jobId: 'Rent' })
    // Typing another amount meanwhile doesn't lose it.
    const typed = changed(included, { ...included.change, amount: -200 } as typeof included.change)
    expect(typed.asks).toBe(true)
    expect([part!.isMine, included.isMine, typed.isMine]).toEqual([false, false, true])
    expect(answered(typed, false).change).toMatchObject({ amount: -200, jobId: 'Rent' })
  })

  it('names a new job that others wait for in plain text, unless the person left it out', () => {
    const job = suggestion('g', [{ ...add, name: 'Ti\u202Eres' }])
    const items = toItems([job], new Map())
    expect(around(items, [], TODAY, l).waitingJobs).toEqual(new Map([[job.id, 'Ti res']]))
    expect(around(items, [], TODAY, l).newJobs.get(job.id)).toMatchObject({ id: job.id, kind: 'goal', target: usd(600), archived: false })
    const out = toItems([job], new Map([[job.id, items[0]!.parts!.map((p) => ({ ...p, out: true }))]]))
    expect(around(out, [], TODAY, l).waitingJobs.size).toBe(0)
  })

  it('works out each of several on what the one before it left', () => {
    const items = toItems([suggestion('g', [move('Rent', usd(700))]), suggestion('g', [move('Rent', usd(200))]), suggestion('g', [move('Rent', usd(150))])], new Map())
    const { each, total } = lookAtAll(items, l, around(items, [], TODAY, l))
    expect(each.map((e) => e.worked.freeMoney.from)).toEqual([usd(1000), usd(300), usd(100)])
    expect(each[1]!.on).toBe(each[0]!.worked.after)
    expect(each[2]!.worked.problems.map((p) => p.text)).toEqual(['There is only $100 to move.'])
    expect(total.freeMoney.to).toBe(usd(100))
  })
})
