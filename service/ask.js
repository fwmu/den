// Ask the owner for the two OAuth apps, from their phone, and set the service up: HOST=tailscale-address WRANGLER=… node ask.js
// The secrets go from the form into wrangler's standard input. They're never printed, logged or written to a file, and never in an
// argument that `ps` could show. Listen only on an address that is encrypted and private, such as Tailscale's.
import {spawn} from 'node:child_process'
import {randomBytes, timingSafeEqual} from 'node:crypto'
import http from 'node:http'
import {fileURLToPath} from 'node:url'

const host = process.env.HOST, port = Number(process.env.PORT ?? 8790), wrangler = process.env.WRANGLER ?? 'wrangler'
if (!/^(100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|127\.0\.0\.1)$/.test(host ?? '')) throw Error('HOST has to be a Tailscale address')
const here = fileURLToPath(new URL('.', import.meta.url)), key = randomBytes(24).toString('base64url'), origin = `http://${host}:${port}`
const FORMS = {
  GITHUB_ID: ['GitHub client ID', /^[A-Za-z0-9.]{16,40}$/], GITHUB_SECRET: ['GitHub client secret', /^[A-Za-z0-9_]{30,100}$/],
  GOOGLE_ID: ['Google client ID', /^[\w.-]{10,120}\.apps\.googleusercontent\.com$/], GOOGLE_SECRET: ['Google client secret', /^[\w-]{20,100}$/],
}
let login = {state: 'none', text: ''}, setup = {state: 'none', step: ''}, given = null

const run = (words, {input, env = {}, heard = () => {}, quiet = false} = {}) => new Promise(done => {
  const child = spawn(words[0], words.slice(1), {cwd: here, env: {...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true', ...env}, stdio: ['pipe', 'pipe', 'pipe']})
  for (const out of [child.stdout, child.stderr]) out.on('data', d => { heard(String(d)); if (!quiet) process.stdout.write(d) })
  child.on('error', () => done(1)).on('exit', code => done(code ?? 1))
  child.stdin.on('error', () => {}).end(input ?? '')
})

async function logIn() {
  login = {state: 'waits', text: ''}
  const code = await run([wrangler, 'login', '--device', '--browser=false'], {quiet: true, heard: d => { login.text = (login.text + d).slice(-4000) }})
  login = {state: code ? 'failed' : 'done', text: ''}
  console.log(`Cloudflare login: ${login.state}`)
}

async function setUp() {
  const step = async (name, words, more) => {
    setup = {state: 'runs', step: name}
    console.log(`== ${name}`)
    if (await run(words, more)) { setup = {state: 'failed', step: name}; console.log(`failed: ${name}`) }
    return setup.state !== 'failed'
  }
  const {GITHUB_ID, GITHUB_SECRET, GOOGLE_ID, GOOGLE_SECRET} = given
  if (!await step('Database, inbox and service', ['./open.sh'], {env: {GITHUB_ID, GOOGLE_ID, WRANGLER: wrangler}})) return
  // Nothing that wrangler says about a secret is shown, in case it repeats it.
  if (!await step('GitHub secret', [wrangler, 'secret', 'put', 'GITHUB_SECRET'], {input: GITHUB_SECRET, quiet: true})) return
  if (!await step('Google secret', [wrangler, 'secret', 'put', 'GOOGLE_SECRET'], {input: GOOGLE_SECRET, quiet: true})) return
  given = null
  setup = {state: 'done', step: ''}
  console.log('all done')
  setTimeout(() => process.exit(0), 600_000)
}

const e = s => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)
function page(wrong = '') {
  const busy = login.state === 'waits' || setup.state === 'runs', often = login.state === 'waits' && login.text.includes('enter the code') ? 15 : 3
  const plain = login.text.replace(/\x1b\[[0-9;]*m/g, '')
  // Only the login's own page: wrangler also prints links to its docs.
  const link = /https:\/\/dash\.cloudflare\.com\/oauth2\/\S+/.exec(plain)?.[0]
  const code = /enter the code:\s+(\S+)/.exec(plain)?.[1]
  const first = {
    none: '<form method="post" action="login"><button>Start the Cloudflare login</button></form>',
    waits: link ? `${code ? `<p>Copy this code:</p><p class="code">${e(code)}</p>` : ''}<p><a href="${e(link)}" target="_blank" rel="noreferrer">Open Cloudflare</a>${code ? ', enter the code' : ''} and approve it within 5 minutes. Then come back here.</p>` : '<p>Asking Cloudflare…</p>',
    failed: '<p>That didn’t work.</p><form method="post" action="login"><button>Try again</button></form>',
    done: '<p>✓ Logged in.</p>',
  }[login.state]
  const fields = Object.entries(FORMS).map(([name, [label]]) => `<label>${label}<input name="${name}" type="${name.endsWith('SECRET') ? 'password' : 'text'}" required autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false"></label>`).join('')
  const second = {
    none: `<form method="post" action="apps">${fields}<button>Set it up</button></form>`,
    runs: `<p>Working: ${e(setup.step)}…</p>`,
    failed: `<p>This step failed: ${e(setup.step)}. Claude can read why, without the secrets.</p><form method="post" action="again"><button>Try again</button></form><form method="post" action="retype"><button>Type them again</button></form>`,
    done: '<p>✓ All set. The secrets are at Cloudflare, and gone from here. You can close this.</p>',
  }[setup.state]
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">${busy ? '<meta http-equiv="refresh" content="' + often + '">' : ''}<title>Set up the den’s logins</title>
<style>:root{color-scheme:light dark}body{font:18px/1.5 system-ui;max-width:32rem;margin:auto;padding:1rem}label{display:block;margin:1rem 0;font-weight:600}input{display:block;width:100%;box-sizing:border-box;font:16px ui-monospace,monospace;padding:.7rem}button{font:inherit;font-weight:600;padding:.7rem 1.2rem;margin:.4rem 0}.no{color:#c22}.code{font:700 2rem ui-monospace,monospace;user-select:all;-webkit-user-select:all}</style>
<h1>Set up the den’s logins</h1>${wrong && `<p class="no" role="alert">${e(wrong)}</p>`}<h2>1. Cloudflare</h2>${first}${login.state === 'done' ? `<h2>2. The two apps</h2>${second}` : ''}</html>`
}

const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
const server = http.createServer(async (ask, give) => {
  const [, found = '', what = ''] = (ask.url ?? '').split('/')
  const say = (status, text = '', more = {}) => give.writeHead(status, {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'same-origin',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'", ...more,
  }).end(text)
  if (ask.headers.host !== `${host}:${port}` || !same(found, key)) return say(404)
  if (ask.method === 'GET') return what === '' ? say(200, page()) : say(303, '', {location: `/${key}/`})
  if (ask.method !== 'POST' || ask.headers.origin !== origin) return say(403)
  let text = ''
  for await (const part of ask) if ((text += part).length > 4096) return say(413)
  if (what === 'login' && !['waits', 'done'].includes(login.state)) logIn()
  if (login.state === 'done' && what === 'apps' && setup.state === 'none') {
    const form = new URLSearchParams(text), all = {}
    for (const [name, [label, looks]] of Object.entries(FORMS)) {
      all[name] = (form.get(name) ?? '').trim()
      if (!looks.test(all[name])) return say(400, page(`The ${label} doesn’t look right. Nothing was sent.`))
    }
    given = all
    setUp()
  }
  if (what === 'again' && setup.state === 'failed') setUp()
  if (what === 'retype' && setup.state === 'failed') { given = null; setup = {state: 'none', step: ''} }
  say(303, '', {location: `/${key}/`})
})
server.listen(port, host, () => console.log(`${origin}/${key}/`))
