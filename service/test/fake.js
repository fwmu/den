// A made-up GitHub and Google, and the service in Cloudflare's own runtime with an empty database.
import {createHash, randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import http from 'node:http'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const {createTestHarness} = createRequire((process.env.CLOUDFLARE_TOOLS ?? root) + '/')('wrangler')
export const hash = data => createHash('sha256').update(data).digest('hex')
export const KEEPER = 'keep_' + 'k'.repeat(40)

/** `people` has who each provider would say is there: {github: {subject, email, verified}, google: …}. */
export async function world({origin = 'http://publish.test', choose = false} = {}) {
  const people = {github: {subject: '1', email: 'a@example.com', verified: true}, google: {subject: '1', email: 'a@example.com', verified: true}}
  const codes = new Map(), grants = new Map()
  const server = http.createServer(async (ask, give) => {
    const url = new URL(ask.url, 'http://x')
    const json = (value, status = 200) => give.writeHead(status, {'content-type': 'application/json'}).end(JSON.stringify(value))
    const [, provider, what, more] = url.pathname.split('/')
    if (what === 'authorize') {
      const q = Object.fromEntries(url.searchParams), code = randomUUID()
      if (choose && !q.as) {
        const link = (n, who) => `<p><a href="?${url.searchParams.toString().replace(/&/g, '&amp;')}&amp;as=${n}">${who}</a>`
        return give.writeHead(200, {'content-type': 'text/html'}).end(`<!doctype html><title>Made-up ${provider}</title><body style="font:18px system-ui;margin:3rem"><h1>Made-up ${provider}</h1><p>This isn't ${provider}, and it runs on this machine. Who are you?${['Ann', 'Bob', 'Cat'].map((who, i) => link(i + 1, who)).join('')}`)
      }
      if (choose) people[provider] = {subject: String(Number(q.as)), email: `${['', 'ann', 'bob', 'cat'][q.as] ?? 'x'}@example.com`, verified: true}
      codes.set(code, {...q, provider, person: {...people[provider]}})
      return give.writeHead(302, {location: `${q.redirect_uri}?${new URLSearchParams({code, state: q.state})}`}).end()
    }
    if (what === 'token') {
      let text = ''
      for await (const part of ask) text += part
      const q = Object.fromEntries(new URLSearchParams(text)), was = codes.get(q.code)
      codes.delete(q.code)
      const proof = createHash('sha256').update(q.code_verifier ?? '').digest('base64url')
      if (!was || was.provider !== provider || q.client_secret !== `${provider}-secret` || q.redirect_uri !== was.redirect_uri || proof !== was.code_challenge) return json({error: 'no'}, 400)
      const token = randomUUID()
      grants.set(token, was.person)
      return json({access_token: token})
    }
    const person = grants.get((ask.headers.authorization ?? '').slice(7))
    if (!person) return json({}, 401)
    if (provider === 'google') return json({sub: person.subject, email: person.email, email_verified: person.verified})
    json(more === 'emails' ? [{email: person.email, primary: true, verified: person.verified}] : {id: Number(person.subject), login: 'x'})
  })
  await new Promise(ready => server.listen(0, '127.0.0.1', ready))
  const at = `http://127.0.0.1:${server.address().port}`
  // The harness runs the real wrangler.jsonc, with secrets and addresses that only exist here.
  const harness = createTestHarness({root, workers: [{
    configPath: root + 'wrangler.jsonc',
    vars: {
      ORIGIN: origin, FORMS_TO: at, GITHUB_ID: 'github-id', GITHUB_AUTHORIZE: `${at}/github/authorize`, GITHUB_TOKEN_URL: `${at}/github/token`, GITHUB_API: `${at}/github`,
      GOOGLE_ID: 'google-id', GOOGLE_AUTHORIZE: `${at}/google/authorize`, GOOGLE_TOKEN_URL: `${at}/google/token`, GOOGLE_USERINFO: `${at}/google/userinfo`,
    },
    secrets: {GITHUB_SECRET: 'github-secret', GOOGLE_SECRET: 'google-secret', KEEPER_HASH: hash(KEEPER)},
  }]})
  // Each request comes from an address of its own, unless a test says otherwise.
  let last = 0
  const mf = {dispatchFetch: (url, init = {}) => harness.fetch(url, {...init, headers: {'cf-connecting-ip': `2001:db8::${(++last).toString(16)}`, ...init.headers}})}
  let db
  try {
    await harness.listen()
    db = (await harness.getWorker().getEnv()).DB
  } catch (error) {
    server.close()
    throw error
  }
  for (const part of readFileSync(root + 'schema.sql', 'utf8').replace(/--.*$/gm, '').split(';')) if (part.trim()) await db.prepare(part).run()

  /** A browser: it keeps cookies, and follows nothing by itself. */
  const browser = () => {
    const jar = new Map()
    const go = async (path, {form, method, headers = {}} = {}) => {
      const answer = await mf.dispatchFetch(origin + path, {
        method: method ?? (form ? 'POST' : 'GET'), redirect: 'manual', body: form && new URLSearchParams(form),
        headers: {cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...(form ? {origin} : {}), ...headers},
      })
      for (const line of answer.headers.getSetCookie()) {
        const [pair, ...rest] = line.split('; ')
        const [name, value] = [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]
        rest.includes('Max-Age=0') ? jar.delete(name) : jar.set(name, value)
      }
      return {status: answer.status, to: answer.headers.get('location'), headers: answer.headers, text: await answer.text()}
    }
    const consent = async to => (await fetch(to, {redirect: 'manual'})).headers.get('location').slice(origin.length)
    const login = async (provider, from = '/login/') => go(await consent((await go(from + provider, {form: {}})).to))
    const token = async (more = {}) => /<pre>(den_[\w-]+)<\/pre>/.exec((await go('/me/tokens', {form: {name: 'laptop', days: '30', packages: '', new: '1', ...more}})).text)?.[1]
    return {jar, go, consent, login, token}
  }
  const call = async (path, {token, method = 'GET', body, json} = {}) => {
    const answer = await mf.dispatchFetch(origin + path, {method, body: json ? JSON.stringify(json) : body, headers: token ? {authorization: `Bearer ${token}`} : {}})
    const text = await answer.text()
    let said
    try { said = JSON.parse(text) } catch { said = text }
    return {status: answer.status, said, why: said?.errors?.[0]?.detail}
  }
  const upload = (token, name, version = '1.0.0', {change = {}, archive = Buffer.from([0x1f, 0x8b, ...Buffer.from(name + version)])} = {}) => {
    const meta = Buffer.from(JSON.stringify({name, release: {version, sha256: hash(archive), proof: {by: 'publisher'}, yanked: null, ...change}}))
    const size = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
    return call('/api/v1/releases', {token, method: 'PUT', body: Buffer.concat([size(meta.length), meta, size(archive.length), archive])})
  }
  const person = async (handle, subject, provider = 'github') => {
    people[provider] = {subject: String(subject), email: `${handle}@example.com`, verified: true}
    const b = browser()
    await b.login(provider)
    await b.go('/me/handle', {form: {handle}})
    return b
  }
  return {harness, mf, db, people, browser, call, upload, person, async end() { await harness.close(); server.close(); server.closeAllConnections() }}
}
