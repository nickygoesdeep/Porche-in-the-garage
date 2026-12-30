import { useMemo, useRef, type ReactNode } from 'react'
import { formatDay, todayIn } from '../../../../core/src/dates.js'
import type { Ledger } from '../../../../core/src/types.js'
import { useApp } from '../../lib/app.js'
import { agentName, plainText } from '../../lib/plainText.js'
import { count } from '../../lib/signed.js'
import { lookAtAll, lookAtEach, type Around, type Group as GroupOf, type Look, type Part } from '../../lib/suggestionGroups.js'
import { changeWords, differing, headline, isAllShown, movedFigures, suggestionWords } from '../../lib/suggestionWords.js'
import type { Approving, Ended } from '../../lib/useApprove.js'
import type { PanelState } from '../../lib/usePanel.js'
import { WillDo } from '../../ui/EffectList.js'
import { Facts } from '../../ui/Facts.js'
import { FigureTable } from '../../ui/FigureTable.js'
import { Icon } from '../../ui/Icon.js'
import { Panel } from '../../ui/Panel.js'
import { Words } from '../../ui/Words.js'
import { FINISH_FIRST, SuggestionCard } from './SuggestionCard.js'

export interface Pressed {
  /** What was pressed: a suggestion or a group. */
  at: string
  /** The suggestions it is about, in order. */
  ids: string[]
  verb: 'saved' | 'declined'
  /** What to say once all of it went through. */
  done: string
}
export type Decide = (what: Pressed, run: () => Promise<Ended>) => Promise<void>

interface Props {
  group: GroupOf
  ledger: Ledger
  ctx: Around
  approving: Approving
  /** Open on the suggestion being changed. */
  panel: PanelState<string>
  /** One of the suggestions on the page has its form open. */
  isChanging: boolean
  /** The page has room for "All together" beside its group. */
  isWide: boolean
  /** The one filled button on the screen is in this group. */
  isFilled: boolean
  /** It asks whether to decline all of them. */
  isAsking: boolean
  onAsk: (isAsking: boolean) => void
  decide: Decide
  troubleAt: (id: string) => ReactNode
  onOpen: () => void
  onEdit: (id: string, parts: Part[]) => void
}

/** What one AI suggested for one piece of work, to decide on one by one or all at once. */
export function Group(props: Props) {
  const { group, onOpen } = props
  const { timezone, today } = useApp()
  const { items, isOpen } = group
  const { agent, groupTitle } = items[0]!.s
  const date = todayIn(timezone, new Date(items.reduce((last, { s }) => (s.createdAt > last ? s.createdAt : last), '')))
  const id = `group-${group.id}`
  const title = plainText(groupTitle, 100)
  return (
    <section aria-labelledby={id}>
      <div className="from">
        <h2 id={id}>From {agentName(agent)}</h2>
        <span className="hint">
          {date === today ? 'Today' : formatDay(date, today)}, {items.length.toLocaleString('en-US')} waiting
        </span>
        {title && <p>“{title}”</p>}
      </div>
      {isOpen ? (
        <Open {...props} />
      ) : (
        <button className="button outline" data-decide={items[0]!.s.id} aria-describedby={id} onClick={onOpen}>
          Look at {count(items.length, 'suggestion')}
        </button>
      )}
    </section>
  )
}

function Open({ group, ledger, ctx, approving, panel, isChanging, isWide, isFilled, isAsking, onAsk, decide, troubleAt, onEdit }: Props) {
  const { today } = useApp()
  const { items, shown } = group
  const looks = useMemo(() => lookAtEach(shown, ledger, ctx), [shown, ledger, ctx])
  const more = items.length - shown.length
  return (
    <div className={isWide ? 'columns' : 'column'}>
      <div className="column">
        <ul className="cards">
          {shown.map((item) => (
            <SuggestionCard
              key={item.s.id}
              item={item}
              look={looks.get(item.s.id) ?? null}
              today={today}
              ctx={ctx}
              approving={approving}
              panel={panel}
              isAnyChanging={isChanging}
              isFilled={isFilled && shown.length === 1}
              decide={decide}
              trouble={troubleAt(item.s.id)}
              onEdit={(parts) => onEdit(item.s.id, parts)}
            />
          ))}
        </ul>
        {more > 0 && <p className="hint">{count(more, 'more suggestion')} from this piece of work. You'll see them here as you decide on these.</p>}
      </div>
      {shown.length > 1 && (
        <div className="column together">
          <Together {...{ group, ledger, ctx, approving, panel, isFilled, isAsking, onAsk, decide, looks }} isAnyChanging={isChanging} trouble={troubleAt(group.id)} />
        </div>
      )}
    </div>
  )
}

type TogetherProps = Pick<Props, 'group' | 'ledger' | 'ctx' | 'approving' | 'panel' | 'isFilled' | 'isAsking' | 'onAsk' | 'decide'> & {
  looks: ReturnType<typeof lookAtEach>
  /** One of these, or one in another group, has its form open. */
  isAnyChanging: boolean
  trouble: ReactNode
}

/** What all of those shown come to, one after another. */
function Together({ group: { id, shown }, ledger, ctx, approving, panel, isFilled, isAsking, onAsk, decide, looks, isAnyChanging, trouble }: TogetherProps) {
  const { readOnly, today } = useApp()
  const { each, total } = useMemo(() => lookAtAll(shown, ledger, ctx), [shown, ledger, ctx])
  const inTheWay = each.filter((e) => e.worked.problems.length > 0)
  // What is wrong with one by itself is on its own card already.
  const clash = inTheWay.find((e) => looks.get(e.s.id)!.worked.problems.length === 0)
  const wordsOf = ({ changes, worked, on }: Look) => changeWords(changes, worked, on, today, ctx.newJobs)
  const isOff = inTheWay.length > 0 || each.length < shown.length || each.some((e) => !isAllShown(e.changes, wordsOf(e)))
  // What is approved is each as it is after the ones before it, which can say something else than its card.
  const others = isOff ? [] : each.flatMap((e) => differing(wordsOf(looks.get(e.s.id)!), wordsOf(e)))
  const opener = useRef<HTMLButtonElement>(null)
  async function declineAll() {
    const ended = await approving.declineAll(shown.map((i) => i.s))
    // The group may go on with those that weren't shown yet.
    onAsk(false)
    return ended
  }
  const isChanging = shown.some(({ s }) => s.id === panel.open)
  const waits = `waits-${id}`
  const n = shown.length
  const doubles = shown.reduce((sum, { s }) => sum + (ctx.doubles.get(s.id)?.size ?? 0), 0)
  const press = { at: id, ids: shown.map(({ s }) => s.id) }
  return (
    <div className="card">
      <h3>All {n} together</h3>
      {isOff ? (
        clash ? (
          <p className="warning">
            <Icon name="warning" />
            <span>{`Together these don't fit. ${headline(clash.changes, suggestionWords(clash.changes, clash.worked, clash.on, today, ctx.newJobs))}: ${clash.worked.problems[0]!.text}`}</span>
          </p>
        ) : (
          <p>
            <Words said={{ tone: 'note', text: "They can't be approved all at once until each one by itself can be." }} />
          </p>
        )
      ) : (
        <>
          <FigureTable title="If you approve" figures={movedFigures(total)} />
          {others.length > 0 && <p className="hint">Different from above, once the ones before it are saved:</p>}
          {others.map(({ title, facts }, i) => (
            <div key={i} className="change">
              <h4>{title}</h4>
              <Facts facts={facts} />
            </div>
          ))}
          <WillDo after={total.after} />
        </>
      )}
      {doubles > 0 && (
        <p>
          <Words said={{ tone: 'note', text: doubles === 1 ? '1 of these may be a double. It says so on its own card.' : `${doubles.toLocaleString('en-US')} of these may be doubles. Each says so on its own card.` }} />
        </p>
      )}
      {trouble}
      {isAnyChanging && <p id={waits} className="hint">{FINISH_FIRST}</p>}
      <div className="actions">
        <button
          className={isFilled ? 'button' : 'button outline'}
          disabled={readOnly || isOff || isChanging}
          aria-describedby={isChanging ? waits : undefined}
          onClick={() => void decide({ ...press, verb: 'saved', done: `All ${n} saved.` }, () => approving.approveAll(each))}
        >
          Approve all {n}
        </button>
        {/* A form anywhere on the page takes the place of its question. */}
        <button ref={opener} className="button text" disabled={readOnly || isAnyChanging} aria-expanded={isAsking} aria-describedby={isAnyChanging ? waits : undefined} onClick={() => onAsk(!isAsking)}>
          Decline all {n}
        </button>
      </div>
      {isAsking && (
        <Panel inset title={`Decline all ${n}?`}>
          <p>Nothing in them happens, and they leave this page. This can't be undone.</p>
          <div className="actions">
            <button className="button" disabled={readOnly} onClick={() => void decide({ ...press, verb: 'declined', done: `All ${n} declined.` }, declineAll)}>
              Decline all {n}
            </button>
            <button
              className="button text"
              onClick={() => {
                onAsk(false)
                opener.current?.focus()
              }}
            >
              Keep them
            </button>
          </div>
        </Panel>
      )}
    </div>
  )
}
