import { readFileSync } from 'node:fs'

const theme = new URL('../../web/src/theme.css', import.meta.url)

/** The files theme.css loads, in order, such as "./styles/tokens.css". */
export const cssFiles = (): string[] =>
  [...readFileSync(theme, 'utf8').matchAll(/^@import '(\.\/styles\/[\w-]+\.css)';$/gm)].map((found) => found[1]!)

/** Every rule of the app's own, in the order the browser gets them. */
export const appCss = (): string => cssFiles().map((file) => readFileSync(new URL(file, theme), 'utf8')).join('\n')
