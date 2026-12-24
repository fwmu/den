// Tell the keeper by email that uploads wait. All that came since the last time goes in one message.
import {now} from './util.js'

const FROM = {email: 'den@rattle.fast', name: 'The den'}
const MOST = 30

export async function tell(env) {
  if (!env.MAIL || !env.ALERT_TO) return
  const {results} = await env.DB.prepare(
    `SELECT releases.id, releases.name, version, handle,
            names.first IS NOT NULL AND NOT EXISTS (SELECT 1 FROM releases AS old WHERE old.name = names.name AND old.state = 'published') AS new
     FROM releases JOIN names ON names.name = releases.name LEFT JOIN accounts ON accounts.id = releases.account
     WHERE state = 'waiting' AND releases.id NOT IN (SELECT release FROM told) ORDER BY releases.created, releases.rowid LIMIT 200`).all()
  if (!results.length) return
  const all = await env.DB.prepare("SELECT count(*) AS n FROM releases WHERE state = 'waiting'").first('n')
  const lines = results.slice(0, MOST).map(r => `- ${r.name} ${r.version}, from ${r.handle ?? 'a deleted account'}${r.new ? ' (a new name)' : ''}`)
  if (results.length > MOST) lines.push(`- and ${results.length - MOST} more`)
  const [one] = results
  await env.MAIL.send({
    from: FROM, to: env.ALERT_TO,
    subject: results.length === 1 ? `The den: ${one.name} ${one.version} waits for you` : `The den: ${results.length} uploads wait for you`,
    text: `New at publish.rattle.fast:\n\n${lines.join('\n')}\n\n${all === 1 ? 'One upload waits' : `${all} uploads wait`} in all. Nobody has checked or read this yet. The keeper's job proves what comes in and publishes what the rules allow.\nThe rest waits for you, such as an author's first package.\n`,
  })
  // Only once it's sent, so that a failure is tried again.
  await env.DB.batch(results.map(r => env.DB.prepare('INSERT OR IGNORE INTO told (release, at) VALUES (?, ?)').bind(r.id, now())))
}
