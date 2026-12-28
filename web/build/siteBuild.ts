import type { Plugin } from 'vite'

/** The database's address. Built into the page, so it has to be right before anything is deployed. */
function databaseOrigin(value: string | undefined): string {
  const url = value && URL.canParse(value) ? new URL(value) : null
  if (url?.protocol !== 'https:' || url.href.replace(/\/$/, '') !== url.origin) {
    throw new Error('VITE_SUPABASE_URL must be an https address with nothing after the host, such as https://your-project-ref.supabase.co')
  }
  return url.origin
}

/** Everyone who opens the site can read this key, and a secret one passes every access rule. The value is never printed. */
function checkKey(value: string | undefined): void {
  // The whole of it, so that nothing pasted after a good key goes out with it, with a gap between them or without.
  if (!value || !/^sb_publishable_[\w-]+$/.test(value) || value.includes('sb_secret_')) {
    throw new Error('VITE_SUPABASE_PUBLISHABLE_KEY must be one key that starts with sb_publishable_. Never put a secret key there: it would be public.')
  }
}

/**
 * What the page may load and talk to. Who may put it in a frame can only be said in a header, so that part is in vercel.json,
 * and the database's address is in no file here, so this part is written when the site is built.
 */
const policyFor = (database: string) =>
  [
    "default-src 'none'", "script-src 'self'", "style-src 'self'", "font-src 'self'", "img-src 'self' data:", "worker-src 'self'", "manifest-src 'self'",
    `connect-src 'self' ${database}`, "base-uri 'none'", "object-src 'none'", "form-action 'none'",
  ].join('; ')

/** Refuses to build a site with the wrong settings, and gives the page its security policy. Not used while developing. */
export function siteBuild(): Plugin {
  let policy = ''
  return {
    name: 'site-build',
    apply: 'build',
    configResolved({ env }) {
      checkKey(env.VITE_SUPABASE_PUBLISHABLE_KEY)
      policy = policyFor(databaseOrigin(env.VITE_SUPABASE_URL))
    },
    // First in the page, since it counts only for what comes after it.
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }],
  }
}
