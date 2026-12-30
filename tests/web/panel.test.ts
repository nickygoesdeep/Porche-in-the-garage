import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { Panel } from '../../web/src/ui/Panel.js'

it('is a panel of its own, or a grey inset inside one', () => {
  const drawn = (inset?: boolean) => renderToStaticMarkup(createElement(Panel, { title: 'Undo?', inset, children: 'Words' }))
  expect(drawn()).toContain('<section class="card panel"')
  expect(drawn(true)).toContain('<section class="panel inset"')
})
