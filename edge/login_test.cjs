// Signs in and plays music through the real Worker in Cloudflare's local runtime, with a stand-in for
// Spotify: node edge/login_test.cjs [screenshot folder]. Needs miniflare 4 and Playwright.
const { Miniflare, Response } = require('miniflare')
const { chromium } = require('playwright')
const path = require('node:path'), fs = require('node:fs'), crypto = require('node:crypto'), os = require('node:os'), http = require('node:http'), https = require('node:https'), net = require('node:net')
const { execFileSync } = require('node:child_process')
const root = path.resolve(__dirname, '..'), out = process.argv[2]
const BASE = 'https://strum.example', ID = '0123456789abcdef0123456789abcdef'
let failed = 0
const check = (name, ok, more = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : '  ' + more}`); if (!ok) failed++ }

// ---- the stand-in ----
const seen = [], tokens = { access: 'A1', refresh: 'R1', n: 1 }
let challenge = '', device = true, revoked = false
const track = (n, name) => ({ name, uri: 'spotify:track:' + n, duration_ms: 200000, artists: [{ name: 'Test Artist' }], album: { name: 'Test Album', images: [{ url: `https://i.scdn.co/image/${n % 3}`, width: 300, height: 300 }] } })
const all = Array.from({ length: 8 }, (_, i) => track(i, 'Real Song ' + i))
const state = { is_playing: false, progress_ms: 30000, item: all[0], device: { id: 'd1', name: 'Desk', is_active: true, volume_percent: 50 }, repeat_state: 'off', shuffle_state: false }
const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })
async function spotify(req) {
  const u = new URL(req.url), body = await req.text(), at = u.host + u.pathname
  seen.push({ method: req.method, at, query: u.search, body, auth: req.headers.get('authorization'), cookie: req.headers.get('cookie') })
  if (at === 'accounts.spotify.com/api/token') {
    const f = new URLSearchParams(body)
    if (f.get('client_id') !== ID) return json({ error: 'invalid_client' }, 400)
    if (f.get('grant_type') === 'authorization_code') {
      const ok = f.get('code') === 'the/code' && f.get('redirect_uri') === BASE + '/callback' && crypto.createHash('sha256').update(f.get('code_verifier')).digest('base64url') === challenge
      if (!ok) return json({ error: 'invalid_grant' }, 400)
    } else {
      if (revoked || f.get('refresh_token') !== tokens.refresh) return json({ error: 'invalid_grant' }, 400)
      tokens.n++; tokens.access = 'A' + tokens.n; tokens.refresh = 'R' + tokens.n
    }
    return json({ access_token: tokens.access, refresh_token: tokens.refresh, expires_in: 3600 })
  }
  if (u.host !== 'api.spotify.com') return new Response('no', { status: 500 })
  if (req.headers.get('authorization') !== 'Bearer ' + tokens.access) return json({ error: { status: 401 } }, 401)
  const p = u.pathname.slice(3)
  if (req.method === 'GET') {
    if (p === '/me/player') return device ? json(state) : new Response(null, { status: 204 })
    if (p === '/me/player/queue') return json({ queue: all.slice(1, 4) })
    if (p === '/me/player/devices') return json({ devices: [{ id: 'd1', name: 'Desk', is_active: false }, { id: 'd2', name: 'Kitchen Echo', is_active: false }] })
    if (p === '/me/player/recently-played') return json({ items: all.slice(0, 5).map(track => ({ track })) })
    if (p === '/me/top/tracks') return json({ items: all })
    if (p === '/me/tracks') return json({ items: all.slice(2).map(track => ({ track })) })
    if (p === '/me/albums') return json({ items: [{ album: { id: 'al1', name: 'Test Album', uri: 'spotify:album:al1', artists: [{ name: 'Test Artist' }], images: all[1].album.images } }] })
    if (p === '/me/playlists') return json({ items: [null, { id: 'p1', name: 'Mine', uri: 'spotify:playlist:p1', owner: { display_name: 'Me' }, images: all[0].album.images }, { id: 'p2', name: 'Followed', uri: 'spotify:playlist:p2', images: null }] })
    if (p === '/playlists/p1/items') return json({ items: all.map(item => ({ item })) })
    if (p === '/playlists/p2/items') return json({ error: { status: 403 } }, 403)
    if (p === '/me/library/contains') return json([true])
    if (p === '/search') return json({ tracks: { items: [track(5, 'Found ' + u.searchParams.get('q'))] }, albums: { items: [] }, playlists: { items: [null] } })
  }
  if (p.startsWith('/me/player') && !device && !u.searchParams.get('device_id')) return json({ error: { status: 404, reason: 'NO_ACTIVE_DEVICE' } }, 404)
  if (p === '/me/player/play') { state.is_playing = true; const o = body && JSON.parse(body).offset; if (o) { state.item = all.find(t => t.uri === o.uri); state.progress_ms = 0 } }
  if (p === '/me/player/pause') state.is_playing = false
  if (p === '/me/player/seek') state.progress_ms = +u.searchParams.get('position_ms')
  return new Response(null, { status: 204 })
}
const last = (method, part) => [...seen].reverse().find(s => s.method === method && s.at.includes(part))

async function main() {
  const file = p => ({ type: p.endsWith('.wasm') ? 'CompiledWasm' : 'ESModule', path: path.join(root, p) })
  const mf = new Miniflare({ modulesRoot: root, modules: ['edge/worker.js', 'target/edge.wasm', 'target/web/page.js'].map(file), compatibilityDate: '2025-06-01', outboundService: spotify })
  const hit = (p, init) => mf.dispatchFetch(BASE + p, { redirect: 'manual', ...init })

  check('the API is closed to other sites', (await hit('/v1/me')).status === 403)
  check('and to anyone not signed in', (await hit('/v1/me', { headers: { 'x-strum': '1' } })).status === 401)
  check('a sign-in form on another site is refused', (await hit('/login', { method: 'POST', body: 'client=' + ID, headers: { origin: 'https://evil.example' } })).status === 403)

  const logs = []
  // Every hostname leads through a proxy to one local HTTPS server, so redirects, cookies and policies are the real thing.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'strum-')), key = dir + '/k', cert = dir + '/c'
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=test'], { stdio: 'ignore' })
  const server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, async (req, res) => {
    const u = new URL(req.url, 'https://' + req.headers.host)
    if (u.host === 'accounts.spotify.com') {
      challenge = u.searchParams.get('code_challenge')
      check('Spotify is asked for exactly this app', u.searchParams.get('client_id') === ID && u.searchParams.get('redirect_uri') === BASE + '/callback')
      res.setHeader('content-type', 'text/html')
      return res.end(`<a id="agree" href="${BASE}/callback?code=the%2Fcode&state=${u.searchParams.get('state')}">Agree</a>`)
    }
    if (u.host === 'i.scdn.co') {
      const hue = [20, 200, 300][u.pathname.slice(-1)]
      res.setHeader('content-type', 'image/svg+xml'); res.setHeader('access-control-allow-origin', '*')
      return res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="hsl(${hue} 60% 40%)"/><circle cx="150" cy="150" r="80" fill="hsl(${hue} 70% 75%)"/></svg>`)
    }
    const parts = []; for await (const x of req) parts.push(x)
    const { host, connection, 'content-length': _, 'transfer-encoding': __, ...headers } = req.headers
    const got = await hit(u.pathname + u.search, { method: req.method, headers, body: parts.length ? Buffer.concat(parts) : undefined })
    res.statusCode = got.status
    for (const [k, v] of got.headers) if (k !== 'set-cookie' && k !== 'content-encoding' && k !== 'content-length') res.setHeader(k, v)
    if (got.headers.getSetCookie().length) res.setHeader('set-cookie', got.headers.getSetCookie())
    res.end(Buffer.from(await got.arrayBuffer()))
  }).listen(0, '127.0.0.1')
  await new Promise(ok => server.once('listening', ok))
  const proxy = http.createServer().on('connect', (_, a) => {
    const b = net.connect(server.address().port, '127.0.0.1', () => { a.write('HTTP/1.1 200 OK\r\n\r\n'); a.pipe(b); b.pipe(a) })
    a.on('error', () => b.destroy()); b.on('error', () => a.destroy())
  }).listen(0, '127.0.0.1')
  await new Promise(ok => proxy.once('listening', ok))
  const browser = await chromium.launch({ proxy: { server: 'http://127.0.0.1:' + proxy.address().port } })
  const c = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, ignoreHTTPSErrors: true })
  c.setDefaultTimeout(8000)
  const p = await c.newPage()
  p.on('console', m => m.type() === 'error' && logs.push(m.text())); p.on('pageerror', e => logs.push(e.stack))
  const shot = async n => { if (out) { fs.mkdirSync(out, { recursive: true }); await p.screenshot({ path: path.join(out, n + '.png') }) } }
  const texts = () => p.evaluate(() => window.strum.frame().runs.map(r => r.text))
  const shows = (text, name) => p.waitForFunction(t => window.strum?.frame().runs.some(r => r.text.includes(t)), text, { timeout: 5000 }).then(() => check(name, true), async () => check(name, false, (await texts().catch(() => [])).join(' | ') + ' ' + logs.join(' ')))
  const until = async (name, f) => { for (let i = 0; i < 60; i++) { if (f()) return check(name, true); await p.waitForTimeout(50) } check(name, false, JSON.stringify(seen.slice(-6))) }
  const tap = async name => {
    const r = await p.evaluate(n => { const all = window.strum.frame().controls.filter(c => (c.name || c.value || '').includes(n)); return all.length ? [...all.at(-1).rect] : null }, name)
    if (!r) return check(`"${name}" is there to tap`, false, (await texts()).join(' | '))
    await p.touchscreen.tap(r[0] + r[2] / 2, r[1] + r[3] / 2); await p.waitForTimeout(80)
  }

  await p.goto(BASE + '/'); await shot('signin')
  await p.fill('#client', 'nonsense'); await p.click('button')
  check('a wrong Client ID gets an explanation', (await p.textContent('.bad')).includes('Client ID'))
  await p.fill('#client', ID); await p.click('button'); await p.click('#agree')
  await shows('Mine', 'signing in shows the real playlists')
  await shows('Real Song 0', 'and what is playing')
  check('the page cannot read the tokens', !(await p.evaluate(() => document.cookie)).includes('strum'))
  check("the browser's cookies never go to Spotify", seen.every(s => !s.cookie))
  await p.waitForTimeout(600); await shot('home')

  await tap('Play'); await until('Play reaches Spotify', () => last('PUT', '/play'))
  await tap('Mine'); await shows('Real Song 3', 'a playlist opens'); await shot('playlist')
  await tap('Real Song 3'); await until('a tapped song plays in its playlist', () => (last('PUT', '/play')?.body ?? '') === '{"context_uri":"spotify:playlist:p1","offset":{"uri":"spotify:track:3"}}')
  await tap('Library'); await p.waitForTimeout(100); await shot('library')
  await tap('Listen'); await tap('Followed'); await shows('No songs to show', "a playlist Spotify won't list says so"); await shot('closed')

  await tap('Search'); const f = p.locator('#field'); await f.tap(); await f.pressSequentially('moon', { delay: 30 })
  await shows('Found moon', 'search answers while the keyboard is up'); await shot('search')

  tokens.access = 'gone'
  await p.waitForTimeout(5600)
  check('an expired token is renewed on its own', tokens.access !== 'gone' && last('GET', '/me/player')?.auth === 'Bearer ' + tokens.access)
  check('once, not once per request', tokens.n === 2, `${tokens.n}`)

  device = false; state.is_playing = false
  await tap('Listen'); await tap('Mine'); await p.waitForTimeout(200); await tap('Real Song 2')
  await shows('Kitchen Echo', 'with nothing active, Strum asks where to play'); await shot('choose')
  await tap('Kitchen Echo'); await until('and plays it there', () => last('PUT', '/play')?.query === '?device_id=d2')

  revoked = true; tokens.access = 'gone2'
  await p.waitForSelector('#client', { timeout: 9000 }).then(() => check('losing access leads back to signing in', true), () => check('losing access leads back to signing in', false))
  check('with the Client ID remembered', await p.inputValue('#client').catch(() => '') === ID)
  await p.goto(BASE + '/demo'); await shows('Sunday, Unhurried', 'the demo needs no account')
  check('no page errors', !logs.filter(l => !/status of (401|403|404|400)/.test(l)).length, logs.join('\n'))
  await browser.close(); server.close(); proxy.close(); await mf.dispose()
  console.log(failed ? `${failed} failed` : 'all passed'); process.exit(failed ? 1 : 0)
}
main().catch(e => { console.error(e); process.exit(1) })
