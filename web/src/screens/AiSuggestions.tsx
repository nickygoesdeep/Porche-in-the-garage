import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../lib/app.js'
import { useFocusNext } from '../lib/focus.js'
import { around, toGroups, toItems, type Edits, type Part } from '../lib/suggestionGroups.js'
import { useApprove } from '../lib/useApprove.js'
import { usePanel } from '../lib/usePanel.js'
import { linkTo } from '../lib/useRoute.js'
import { useSaid } from '../lib/useSaid.js'
import { BackLink } from '../ui/BackLink.js'
import { Notices } from '../ui/Notices.js'
import { Said } from '../ui/Said.js'
import { Title } from '../ui/Title.js'
import { Group, type Decide } from './suggestions/Group.js'
import { Trouble, type WhatWentWrong } from './suggestions/Trouble.js'

/** Everything connected AIs suggest that the person hasn't decided on. Nothing in it has happened. */
export function AiSuggestions() {
  const { data, today, writer } = useApp()
  const { ledger, suggestions, promises } = data
  const approving = useApprove()
  const panel = usePanel<string>()
  const { said, say, clear } = useSaid()
  const focusNext = useFocusNext(writer.saving)
  const page = useRef<HTMLDivElement>(null)
  const [edits, setEdits] = useState<Edits>(new Map())
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const [wrong, setWrong] = useState<WhatWentWrong | null>(null)
  const [hasApproved, setHasApproved] = useState(false)

  const items = useMemo(() => toItems(suggestions ?? [], edits), [suggestions, edits])
  const groups = useMemo(() => toGroups(items, opened), [items, opened])
  const ctx = useMemo(() => around(items, promises, today, ledger), [items, promises, today, ledger])

  const headings = () => [...(page.current?.querySelectorAll<HTMLElement>('[data-decide]') ?? [])]
  const nameOf = (id: string) => (heading: HTMLElement) => heading.dataset.decide === id

  const decide: Decide = async (what, run) => {
    clear()
    setWrong(null)
    // What was pressed may go, and then the next one stands in its place.
    const place = headings().findIndex(nameOf(what.ids[0]!))
    const { outcome, done, reason } = await run()
    if (what.verb === 'saved' && done > 0) setHasApproved(true)
    if (outcome === 'saved') return say(what.done, () => headings()[place])
    setWrong({ at: what.at, outcome, reason, done, ids: what.ids, verb: what.verb })
    focusNext(() => headings()[place])
  }

  // One that got no answer can arrive later. Once it is gone from the page, what was said about it may no longer be so.
  const { lookAgain } = approving
  const lost = wrong?.outcome === 'unanswered' || wrong?.outcome === 'unknown' ? wrong.ids[wrong.done]! : null
  const isLostGone = lost !== null && suggestions !== null && !suggestions.some((s) => s.id === lost)
  useEffect(() => {
    if (!isLostGone) return
    let isCurrent = true
    void lookAgain(lost).then((state) => {
      if (!isCurrent) return
      setWrong((now) => {
        if (!now) return now
        if (state === null) return { ...now, outcome: 'unknown' }
        if (state === 'approved') return { ...now, outcome: 'already' }
        return now.verb === 'declined' && (state === 'declined' || state === 'withdrawn') ? null : { ...now, outcome: 'decided' }
      })
    })
    return () => {
      isCurrent = false
    }
    // Asked once for each, not again for every new `lookAgain`.
  }, [isLostGone, lost])

  const isChanging = groups.some((g) => g.isOpen && g.shown.some(({ s, parts }) => parts !== null && s.id === panel.open))
  // Closed groups count, so that opening one doesn't widen the page. Once wide it stays so, and never jumps while they decide.
  const [isWide, setIsWide] = useState(false)
  if (!isWide && groups.some((g) => g.items.length > 1)) setIsWide(true)
  /** The group asked about, one at a time. Opening a form ends the question, and so does having nothing left to ask about. */
  const [asking, setAsking] = useState<string | null>(null)
  const isAsking = groups.some((g) => g.isOpen && g.shown.length > 1 && g.id === asking)
  if (asking !== null && (isChanging || !isAsking)) setAsking(null)
  /** One filled button on the screen: the first group's, or that of the form or question that is open. */
  const filledAt = isChanging || isAsking ? null : groups.find((g) => g.isOpen)?.id
  const isOnPage = wrong && groups.some((g) => g.isOpen && (g.id === wrong.at ? g.shown.length > 1 : g.shown.some((i) => i.s.id === wrong.at)))
  const isAnyLeft = items.some(({ s }) => wrong?.ids.includes(s.id))
  const trouble = wrong && <Trouble wrong={wrong} isAnyLeft={isAnyLeft} onLoad={() => setWrong(null)} />

  return (
    <div ref={page} className={isWide ? 'decide' : 'decide column narrow'}>
      <BackLink to="/">Home</BackLink>
      <Title>Suggestions from your AIs</Title>
      <p className="lead">
        {suggestions === null
          ? "Suggestions can't be shown offline. They'll be here once you're connected again."
          : suggestions.length === 0 ? 'Nothing is waiting for you.' : 'Nothing here has happened yet. You decide.'}
      </p>
      <Notices />
      <Said said={said} />
      {hasApproved && (
        <a {...linkTo('/settings/ai-log')} className="button text start-line">
          See what AIs have changed
        </a>
      )}
      {!isOnPage && trouble && <div className="card">{trouble}</div>}
      {groups.map((group) => (
        <Group
          key={group.id}
          group={group}
          ledger={ledger}
          ctx={ctx}
          approving={approving}
          panel={panel}
          isChanging={isChanging}
          isWide={isWide}
          isFilled={group.id === filledAt}
          isAsking={group.id === asking}
          onAsk={(is) => setAsking(is ? group.id : null)}
          decide={decide}
          troubleAt={(id) => (wrong?.at === id ? trouble : null)}
          onOpen={() => {
            setOpened((now) => new Set([...now, group.id]))
            focusNext(() => headings().find(nameOf(group.shown[0]!.s.id)))
          }}
          onEdit={(id: string, parts: Part[]) => {
            // Whatever went wrong was about how it was before.
            setWrong(null)
            setEdits((now) => new Map([...now, [id, parts]]))
          }}
        />
      ))}
    </div>
  )
}
