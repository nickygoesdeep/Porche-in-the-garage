import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { Balance } from '../../web/src/ui/Balance.js'
import { Figure, FigureWords } from '../../web/src/ui/Figure.js'
import { Meter } from '../../web/src/ui/Meter.js'
import { Paid } from '../../web/src/ui/Paid.js'
import { Title } from '../../web/src/ui/Title.js'
import { Words } from '../../web/src/ui/Words.js'

it('a meter shows how full a job is, and nothing when there is nothing to measure against', () => {
  expect(renderToStaticMarkup(createElement(Meter, { level: 42, kind: 'bill' }))).toBe('<span class="meter bill" aria-hidden="true"><i style="width:42%"></i></span>')
  expect(renderToStaticMarkup(createElement(Meter, { level: 0, kind: 'goal' }))).toContain('width:0%')
  expect(renderToStaticMarkup(createElement(Meter, { level: null, kind: 'bill' }))).toBe('')
})

it('a figure reads as one sentence, and can be the heading of the page', () => {
  expect(renderToStaticMarkup(createElement(Figure, { amount: '$60.00', children: 'in this job' }))).toBe('<p class="figure"><strong class="amount">$60.00</strong> <span>in this job</span></p>')
  expect(renderToStaticMarkup(createElement(Title, { className: 'figure', children: createElement(FigureWords, { amount: '$600', children: 'has no job yet' }) }))).toMatch(/^<h1 class="title figure" tabindex="-1"><strong class="amount">\$600<\/strong> <span>has no job yet<\/span><\/h1>$/)
})

it('every tone but the plain one comes with an icon', () => {
  const draw = (tone: 'warning' | 'soon' | 'note' | 'good' | 'plain') => renderToStaticMarkup(createElement(Words, { said: { text: 'x', tone } }))
  for (const tone of ['warning', 'soon', 'note', 'good'] as const) expect(draw(tone), tone).toContain('<svg')
  expect(draw('plain')).not.toContain('<svg')
  expect(new Set((['warning', 'soon', 'note', 'good'] as const).map((t) => draw(t).replace(/class="[^"]*"/g, ''))).size).toBe(4)
})

it('money owed is a minus to the eye and "You owe" to a screen reader', () => {
  const draw = (kind: 'card' | 'checking', balance: number) => renderToStaticMarkup(createElement(Balance, { kind, balance }))
  expect(draw('card', -50_000)).toBe('<span class="unseen">You owe $500</span><span aria-hidden="true">\u2212$500.00</span>')
  expect(draw('card', 500)).toBe('$5.00 in credit')
  expect(draw('checking', 500)).toBe('$5.00')
})

it('a purchase has no sign, and a screen reader is told which way the money went', () => {
  const draw = (cents: number, strong?: boolean) => renderToStaticMarkup(createElement(Paid, { cents, strong }))
  expect(draw(-1250)).toBe('<span class="unseen">paid </span><span class="amount">$12.50</span>')
  expect(draw(1250, true)).toBe('<span class="unseen">money in </span><strong class="amount">+$12.50</strong>')
})
