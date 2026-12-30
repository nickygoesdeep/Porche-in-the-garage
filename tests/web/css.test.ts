import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { cssFiles } from './css.js'

it('theme.css only loads the other files, each of them once', () => {
  const theme = readFileSync('web/src/theme.css', 'utf8')
  expect(theme.trim().split('\n').filter((line) => !line.startsWith('@import '))).toEqual([])
  expect(cssFiles().toSorted()).toEqual(readdirSync('web/src/styles').map((name) => `./styles/${name}`).toSorted())
})
