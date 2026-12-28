import { existsSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { APP_NAME } from '../../core/src/config.js'

const file = (name: string) => new URL(`../../web/public/${name}`, import.meta.url)

it('the installed app has the name from the config, and its icons exist', () => {
  const manifest = JSON.parse(readFileSync(file('manifest.webmanifest'), 'utf8'))
  expect([manifest.name, manifest.short_name]).toEqual([APP_NAME, APP_NAME])
  for (const { src } of manifest.icons) expect(existsSync(file(src.slice(1))), src).toBe(true)
})
