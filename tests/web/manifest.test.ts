import { existsSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { APP_NAME } from '../../core/src/config.js'

const file = (name: string) => new URL(`../../web/public/${name}`, import.meta.url)

it('the installed app has the name from the config, and its icons exist', () => {
  const manifest = JSON.parse(readFileSync(file('manifest.webmanifest'), 'utf8'))
  expect([manifest.name, manifest.short_name]).toEqual([APP_NAME, APP_NAME])
  for (const { src } of manifest.icons) expect(existsSync(file(src.slice(1))), src).toBe(true)
})

it('the frame around the app has the colour of the page', () => {
  const manifest = JSON.parse(readFileSync(file('manifest.webmanifest'), 'utf8'))
  expect([manifest.background_color, manifest.theme_color]).toEqual(['#f3f5f4', '#f3f5f4'])
  const page = readFileSync(new URL('../../web/index.html', import.meta.url), 'utf8')
  expect([...page.matchAll(/theme-color" content="([^"]+)" media="\(prefers-color-scheme: (\w+)/g)].map((found) => [found[2], found[1]])).toEqual([['light', '#f3f5f4'], ['dark', '#121615']])
})

it('each picture of the icon has the size the manifest says', () => {
  const sizeOf = (name: string) => (({ buffer, byteOffset }) => new DataView(buffer, byteOffset))(readFileSync(file(name)))
  const pictures = { 'icon-192.png': 192, 'icon-512.png': 512, 'icon-maskable-512.png': 512, 'apple-touch-icon.png': 180 }
  for (const [name, size] of Object.entries(pictures)) expect([sizeOf(name).getUint32(16), sizeOf(name).getUint32(20)], name).toEqual([size, size])
})

it('describes itself in the words of the front page', () => {
  expect(JSON.parse(readFileSync(file('manifest.webmanifest'), 'utf8')).description).toBe('Know what your money is for.')
  const page = readFileSync(new URL('../../web/index.html', import.meta.url), 'utf8')
  expect(page).toContain('content="Know what your money is for, and check in once a week."')
})
