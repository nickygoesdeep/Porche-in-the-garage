import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { useIsWide } from '../../web/src/lib/useIsWide.js'

it('is the phone order where there is no window to measure', () => {
  const Probe = () => (useIsWide() ? 'wide' : 'phone')
  expect(renderToStaticMarkup(createElement(Probe))).toBe('phone')
})
