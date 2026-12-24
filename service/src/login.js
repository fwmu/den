// Log in with GitHub or Google. Who somebody is, is the provider's own number for them, and never an email address: two
// logins with one address stay two accounts until the person, logged in with one, adds the other.
import {No, challenge, cookie, cookies, now, same, secret, sha256} from './util.js'

const TEN_MINUTES = 600
const MONTH = 30 * 86400

const providers = env => ({
  github: {
    name: 'GitHub', id: env.GITHUB_ID, secret: env.GITHUB_SECRET, scope: 'user:email',
    ask: env.GITHUB_AUTHORIZE ?? 'https://github.com/login/oauth/authorize',
    token: env.GITHUB_TOKEN_URL ?? 'https://github.com/login/oauth/access_token',
    async who(token) {
      const api = env.GITHUB_API ?? 'https://api.github.com'
      const user = await get(`${api}/user`, token)
      const emails = await get(`${api}/user/emails`, token)
      return {subject: user.id, email: emails.find(e => e.primary && e.verified)?.email}
    },
  },
  google: {
    name: 'Google', id: env.GOOGLE_ID, secret: env.GOOGLE_SECRET, scope: 'openid email',
    ask: env.GOOGLE_AUTHORIZE ?? 'https://accounts.google.com/o/oauth2/v2/auth',
    token: env.GOOGLE_TOKEN_URL ?? 'https://oauth2.googleapis.com/token',
    async who(token) {
      const user = await get(env.GOOGLE_USERINFO ?? 'https://openidconnect.googleapis.com/v1/userinfo', token)
      return {subject: user.sub, email: user.email_verified === true ? user.email : undefined}
    },
  },
})

async function get(url, token) {
  const answer = await fetch(url, {headers: {authorization: `Bearer ${token}`, accept: 'application/json', 'user-agent': 'den'}})
  if (!answer.ok) throw new No(502, 'The login service gave no answer that we can use. Try again.')
  return answer.json()
}

const back = (env, provider) => `${env.ORIGIN}/login/${provider}/back`

export async function start(env, name, link) {
  const provider = providers(env)[name]
  if (!provider?.id) throw new No(404, 'There is no such login.')
  const [state, browser, verifier] = [secret(), secret(), secret()]
  await env.DB.batch([
    env.DB.prepare('DELETE FROM logins WHERE expires < ?').bind(now()),
    env.DB.prepare('INSERT INTO logins (hash, browser, provider, verifier, link, expires) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(await sha256(state), await sha256(browser), name, verifier, link ?? null, now() + TEN_MINUTES),
  ])
  const to = new URL(provider.ask)
  to.search = new URLSearchParams({
    client_id: provider.id, redirect_uri: back(env, name), response_type: 'code', scope: provider.scope, state,
    code_challenge: await challenge(verifier), code_challenge_method: 'S256',
  })
  return new Response(null, {status: 303, headers: {location: to.href, 'set-cookie': cookie('login', browser, TEN_MINUTES)}})
}

export async function finish(env, request, name) {
  const provider = providers(env)[name]
  const url = new URL(request.url)
  const [state, code] = [url.searchParams.get('state'), url.searchParams.get('code')]
  const stale = new No(400, 'This login is too old, or it began in another browser. Start again.')
  if (!provider?.id || !state) throw stale
  // Deleted as it is read, so a second use finds nothing.
  const login = await env.DB.prepare('DELETE FROM logins WHERE hash = ? RETURNING *').bind(await sha256(state)).first()
  const browser = cookies(request)['__Host-login']
  if (!login || login.provider !== name || login.expires < now() || !browser || !same(await sha256(browser), login.browser)) throw stale
  if (!code) throw new No(400, `${provider.name} didn't log you in.`)
  const answer = await fetch(provider.token, {
    method: 'POST',
    headers: {accept: 'application/json', 'user-agent': 'den'},
    body: new URLSearchParams({
      grant_type: 'authorization_code', client_id: provider.id, client_secret: provider.secret, code,
      redirect_uri: back(env, name), code_verifier: login.verifier,
    }),
  })
  const token = answer.ok ? (await answer.json()).access_token : null
  if (!token) throw new No(502, `${provider.name} didn't log you in. Start again.`)
  const who = await provider.who(token)
  if (!/^[0-9]{1,40}$/.test(String(who.subject))) throw new No(502, `${provider.name} didn't say who you are.`)
  return login.link === null ? enter(env, name, who) : join(env, request, name, who, login.link)
}

async function enter(env, provider, {subject, email}) {
  subject = String(subject)
  const find = () => env.DB.prepare('SELECT account FROM identities WHERE provider = ? AND subject = ?').bind(provider, subject).first('account')
  let account = await find()
  if (account === null) {
    account = await env.DB.prepare('INSERT INTO accounts (created) VALUES (?) RETURNING id').bind(now()).first('id')
    const added = await env.DB.prepare('INSERT OR IGNORE INTO identities (provider, subject, account, email, added) VALUES (?, ?, ?, ?, ?)')
      .bind(provider, subject, account, email ?? null, now()).run()
    if (!added.meta.changes) {
      // The same person was faster in another window.
      await env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(account).run()
      account = await find()
    }
  } else {
    await env.DB.prepare('UPDATE identities SET email = ? WHERE provider = ? AND subject = ?').bind(email ?? null, provider, subject).run()
  }
  const session = secret()
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires < ?').bind(now()),
    env.DB.prepare('INSERT INTO sessions (hash, account, created, expires) VALUES (?, ?, ?, ?)').bind(await sha256(session), account, now(), now() + MONTH),
    note(env, account, `Logged in with ${provider}`),
  ])
  const headers = new Headers({location: '/me'})
  headers.append('set-cookie', cookie('session', session, MONTH))
  headers.append('set-cookie', cookie('login', '', 0))
  return new Response(null, {status: 303, headers})
}

async function join(env, request, provider, {subject, email}, account) {
  // The browser has to be logged in to that account still.
  if ((await visitor(env, request))?.id !== account) throw new No(400, 'You logged out in between. Start again.')
  await env.DB.prepare('INSERT OR IGNORE INTO identities (provider, subject, account, email, added) VALUES (?, ?, ?, ?, ?)')
    .bind(provider, String(subject), account, email ?? null, now()).run()
  const owner = await env.DB.prepare('SELECT account FROM identities WHERE provider = ? AND subject = ?').bind(provider, String(subject)).first('account')
  if (owner !== account) throw new No(409, 'That login belongs to another account here. Log in with it and delete that account first.')
  await note(env, account, `Added a login with ${provider}`).run()
  return new Response(null, {status: 303, headers: {location: '/me'}})
}

export async function visitor(env, request) {
  const session = cookies(request)['__Host-session']
  if (!session) return null
  return env.DB.prepare('SELECT accounts.* FROM sessions JOIN accounts ON accounts.id = sessions.account WHERE hash = ? AND expires > ? AND deleted IS NULL')
    .bind(await sha256(session), now()).first()
}

export const note = (env, account, what) => env.DB.prepare('INSERT INTO events (account, at, what) VALUES (?, ?, ?)').bind(account, now(), what)
