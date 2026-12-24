// Try the service by hand on this machine: node test/try.js. The people are made up, and all is forgotten at the end.
import http from 'node:http'
import {KEEPER, world} from './fake.js'

const port = Number(process.env.PORT ?? 8788), origin = `http://localhost:${port}`
const w = await world({origin, choose: true})
http.createServer(async (ask, give) => {
  const parts = []
  for await (const part of ask) parts.push(part)
  const answer = await w.mf.dispatchFetch(origin + ask.url, {
    method: ask.method, headers: ask.headers, redirect: 'manual', body: ['GET', 'HEAD'].includes(ask.method) ? undefined : Buffer.concat(parts),
  })
  const headers = Object.fromEntries(answer.headers)
  headers['set-cookie'] = answer.headers.getSetCookie()
  for (const name of ['transfer-encoding', 'content-encoding', 'content-length', 'strict-transport-security']) delete headers[name]
  give.writeHead(answer.status, headers).end(Buffer.from(await answer.arrayBuffer()))
}).listen(port, '127.0.0.1', () => console.log(`${origin}\nrat: RAT_PUBLISH=${origin}\nkeeper: DEN_SERVICE=${origin} DEN_KEEPER=${KEEPER}`))
