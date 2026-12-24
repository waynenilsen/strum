// The Worker's entry point. Workers can only start in JavaScript, so this carries bytes between the
// request, Spotify and edge.blood, which makes every decision.
import module from '../target/edge.wasm'
import { live, demo, scripts } from '../target/web/page.js'

const enc = new TextEncoder(), dec = new TextDecoder()
let e = null

function turn(input) {
  if (!e) { e = new WebAssembly.Instance(module, {}).exports; e.__wasm_call_ctors?.() }
  try {
    const ask = enc.encode(JSON.stringify(input)), p = e.blood_alloc(ask.length, 16) >>> 0
    new Uint8Array(e.memory.buffer, p, ask.length).set(ask)
    for (let room = 32768; ; ) {
      const q = e.blood_alloc(room, 16) >>> 0, n = e.turn(p, ask.length, q, room) >>> 0
      const out = n && n <= room ? JSON.parse(dec.decode(new Uint8Array(e.memory.buffer, q, n))) : null
      e.blood_free(q, room)
      if (out || !n) { e.blood_free(p, ask.length); if (!out) throw Error('edge.blood could not read the request'); return out }
      room = n
    }
  } catch (err) { e = null; throw err } // a trapped instance can't be used again
}

const random = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(66)))).replaceAll('+', '-').replaceAll('/', '_')

export default {
  async fetch(request) {
    const url = new URL(request.url), h = name => request.headers.get(name) ?? ''
    if (Number(h('content-length')) > 65536) return new Response(null, { status: 413 })
    const input = {
      method: request.method, base: url.origin, path: url.pathname, query: url.search, cookie: h('cookie'),
      origin: h('origin'), strum: h('x-strum'), body: await request.text(), random: random(), scripts,
    }
    let out = turn(input)
    if (out.kind === 'fetch') {
      const r = await fetch(out.url, { method: out.method, body: out.body, headers: { 'content-type': 'application/x-www-form-urlencoded' } })
      out = turn({ ...input, upstream: { status: r.status, body: await r.text() } })
    }
    if (out.kind === 'proxy') {
      const headers = { authorization: 'Bearer ' + out.bearer }
      if (out.body) headers['content-type'] = 'application/json'
      const r = await fetch(out.url, { method: out.method, headers, body: out.method === 'GET' ? undefined : out.body })
      const back = new Headers({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
      for (const name of ['content-type', 'retry-after']) if (r.headers.has(name)) back.set(name, r.headers.get(name))
      return new Response(r.body, { status: r.status, headers: back })
    }
    const headers = new Headers()
    for (const { name, value } of out.headers) headers.append(name, value)
    const page = { live, demo }[out.kind]
    return new Response(page ?? (out.body || null), { status: out.status, headers })
  },
}
