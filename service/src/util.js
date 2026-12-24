export const now = () => Math.floor(Date.now() / 1000)

export class No extends Error {
  constructor(status, why) {
    super(why)
    this.status = status
  }
}

const b64url = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
export const secret = () => b64url(crypto.getRandomValues(new Uint8Array(32)))
const digest = async data => new Uint8Array(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? new TextEncoder().encode(data) : data))
export const sha256 = async data => [...await digest(data)].map(b => b.toString(16).padStart(2, '0')).join('')
export const challenge = async verifier => b64url(await digest(verifier))

export function same(a, b) {
  const [x, y] = [new TextEncoder().encode(a), new TextEncoder().encode(b)]
  return x.length === y.length && crypto.subtle.timingSafeEqual(x, y)
}

export const cookies = request => Object.fromEntries((request.headers.get('cookie') ?? '').split(/; */).filter(Boolean).map(pair => {
  const at = pair.indexOf('=')
  return [pair.slice(0, at), pair.slice(at + 1)]
}))
export const cookie = (name, value, seconds) => `__Host-${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${seconds}`

/** The body, and never more of it than `most` bytes, whatever its header says. */
export async function body(request, most) {
  if (Number(request.headers.get('content-length') ?? 0) > most) throw new No(413, `That is larger than ${most} bytes.`)
  const parts = []
  let size = 0
  for await (const part of request.body ?? []) {
    size += part.length
    if (size > most) throw new No(413, `That is larger than ${most} bytes.`)
    parts.push(part)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }
  return all
}

const TEXT = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}
class Html extends String {}
const shown = value => value instanceof Html ? String(value)
  : Array.isArray(value) ? value.map(shown).join('')
  : value === null || value === undefined || value === false ? ''
  : String(value).replace(/[&<>"']/g, c => TEXT[c])
/** A template whose values are escaped, unless they are such templates themselves. */
export const html = (parts, ...values) => new Html(parts.reduce((all, part, i) => all + shown(values[i - 1]) + part))
export const day = at => new Date(at * 1000).toISOString().slice(0, 10)
