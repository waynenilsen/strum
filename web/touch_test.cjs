// Drives the built page with real touch events: node web/touch_test.cjs [screenshot folder]
const { chromium } = require('playwright')
const path = require('node:path')
const page = 'file://' + path.resolve(__dirname, '../target/web/index.html')
const out = process.argv[2]
let failed = 0
const check = (name, ok, more = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : '  ' + more}`); if (!ok) failed++ }

async function open(browser, width, height, scale = 2) {
  const c = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, hasTouch: true, isMobile: true })
  const p = await c.newPage()
  p.on('pageerror', e => check('no page errors', false, e.stack))
  await p.goto(page)
  await p.waitForFunction(() => window.strum && !document.getElementById('wait'))
  const cdp = await c.newCDPSession(p)
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  const t = {
    p, touch,
    rest: ms => p.waitForTimeout(ms),
    controls: () => p.evaluate(() => window.strum.frame().controls.map(c => ({ name: c.name || c.value, role: c.role, rect: [...c.rect] }))),
    texts: () => p.evaluate(() => window.strum.frame().runs.map(r => ({ text: r.text, x: r.x, y: r.y, w: r.w, h: r.h, over: r.overlay }))),
    async has(text) { return (await t.texts()).some(r => r.text.includes(text)) },
    async where(name) {
      const all = (await t.controls()).filter(c => c.name === name)
      if (!all.length) throw Error(`no control "${name}" among: ${(await t.controls()).map(c => c.name).join(' | ')}`)
      const r = all[all.length - 1].rect
      return [r[0] + r[2] / 2, r[1] + r[3] / 2, r]
    },
    async tap(name) { const [x, y] = await t.where(name); await touch('touchStart', x, y); await t.rest(30); await touch('touchEnd'); await t.rest(60) },
    async drag(x0, y0, x1, y1, { steps = 10, gap = 12, hold = 0, end = true } = {}) {
      await touch('touchStart', x0, y0)
      for (let i = 1; i <= steps; i++) { await touch('touchMove', x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps); await t.rest(gap) }
      if (hold) await t.rest(hold)
      if (end) { await touch('touchEnd'); await t.rest(80) }
    },
    shot: async name => { if (out) await p.screenshot({ path: path.join(out, name + '.png') }) },
    close: () => c.close(),
  }
  return t
}
const yOf = async (t, text) => (await t.texts()).find(r => r.text === text)?.y

async function gestures(b) {
  const t = await open(b, 393, 852)
  const y0 = await yOf(t, 'Deep Work')
  await t.drag(200, 600, 200, 400, { hold: 150 })
  const y1 = await yOf(t, 'Deep Work')
  check('a vertical drag scrolls with the finger', Math.abs(y0 - y1 - 200) < 3, `moved ${y0 - y1}`)
  check('and opens nothing', await t.has('Your playlists') || await t.has('Deep Work'))
  await t.rest(300)
  check('a finger that rested does not fling', Math.abs((await yOf(t, 'Deep Work')) - y1) < 1)
  await t.drag(200, 400, 200, 600, { hold: 150 })
  await t.drag(200, 700, 200, 600, { steps: 5, gap: 8 })
  const f0 = await yOf(t, 'First Coffee'); await t.rest(60)
  const f1 = await yOf(t, 'First Coffee')
  check('a flick keeps going', f1 < f0 - 10, `${f0} -> ${f1}`)
  await t.touch('touchStart', 200, 400); await t.rest(60)
  const c0 = (await t.texts())[0]?.y; await t.rest(150)
  check('a touch catches it', Math.abs((await t.texts())[0]?.y - c0) < 0.5)
  await t.touch('touchEnd'); await t.rest(60)
  check('without tapping what was under it', !(await t.controls()).some(c => c.name === 'Back'))

  await t.tap('Library'); await t.shot('library')
  await t.tap('Harbour Lights'); check('a card opens its page', await t.has('Every Window Lit')); await t.shot('album')
  await t.tap('Every Window Lit'); await t.rest(100)
  check('a song plays', (await t.controls()).some(c => c.name === 'Pause'))
  const [rx, ry] = await t.where('Paper Lanterns')
  await t.drag(rx - 60, ry, rx + 70, ry, { end: false }); await t.shot('queue-drag')
  await t.touch('touchEnd'); await t.rest(100)
  check('a row dragged right joins the queue', await t.has('Playing next: Paper Lanterns'))
  await t.tap('Open the player'); await t.rest(100); await t.shot('player')
  check('the player opens', await t.has('Every Window Lit'))
  const [, sy, sr] = await t.where('Position in the song')
  await t.drag(sr[0] + sr[2] * 0.2, sy, sr[0] + sr[2] * 0.5, sy, { end: false })
  await t.shot('scrub'); await t.touch('touchEnd'); await t.rest(60)
  const clock = (await t.texts()).find(r => /^\d+:\d\d$/.test(r.text))?.text
  check('dragging the bar seeks', clock === '2:01' || clock === '2:02', clock)
  await t.drag(300, 350, 120, 350)
  check('a swiped cover plays the queued song', (await t.has('Paper Lanterns')))
  await t.tap('Remove from your library'); await t.rest(60); await t.tap('Save to your library'); check('the heart saves', (await t.controls()).some(c => c.name === 'Remove from your library')); await t.rest(100)
  await t.tap('What plays next'); await t.rest(80); await t.shot('queue'); check('the queue opens', await t.has('Playing next'))
  await t.tap('Close'); await t.tap('Speakers and volume'); await t.rest(80); await t.shot('speakers')
  await t.tap('Kitchen'); check('a speaker is chosen', await t.has('Kitchen'))
  await t.tap('Close the player'); await t.tap('Search'); await t.rest(100)
  await t.p.locator('#field').tap(); await t.p.keyboard.type('moon', { delay: 30 }); await t.rest(150)
  check('typing searches', await t.has('Glasshouse') && await t.has('Orbits')); await t.shot('search')
  check('and keeps what was typed', (await t.p.locator('#field').inputValue()) === 'moon')
  await t.tap('Clear the search'); check('clear empties it', (await t.p.locator('#field').inputValue()) === '')
  console.log('frames', JSON.stringify(await t.p.evaluate(() => window.strum.stats())))
  await t.close()
}

async function clockRuns(b) {
  const t = await open(b, 393, 852, 1)
  await t.tap('Play'); await t.tap('Open the player'); await t.rest(100)
  const now = async () => (await t.texts()).find(r => /^\d+:\d\d$/.test(r.text))?.text
  const a = await now(); await t.rest(2300); const z = await now()
  check('the clock runs while playing', a !== z, `${a} ${z}`)
  await t.close()
}

const SIZES = [['small-phone', 320, 568], ['android', 360, 800], ['iphone', 393, 852], ['large-phone', 440, 956], ['phone-landscape', 852, 393], ['small-landscape', 568, 320], ['fold', 673, 841], ['tablet', 820, 1180], ['tablet-landscape', 1180, 820], ['desktop', 1440, 900]]
async function viewport(b, [name, w, h]) {
  const t = await open(b, w, h, 1)
  const inside = async screen => {
    const bad = (await t.controls()).filter(c => c.role === 7 && c.rect[1] < h && (c.rect[0] < -0.5 || c.rect[0] + c.rect[2] > w + 0.5))
    check(`${name} ${screen}: nothing runs off the sides`, !bad.length, JSON.stringify(bad[0]))
  }
  await inside('home'); await t.shot(`${name}-home`)
  await t.tap('Open the player'); await t.rest(100); await inside('player')
  const cs = await t.controls()
  const keys = ['Shuffle', 'Previous song', 'Play', 'Next song', 'Repeat', 'Save to your library', 'What plays next', 'Close the player', 'Speakers and volume', 'Position in the song'].map(n => cs.find(c => c.name === n))
  check(`${name}: every player control is on screen`, keys.every(c => c && c.rect[1] >= -0.5 && c.rect[1] + c.rect[3] <= h + 0.5), JSON.stringify(cs.map(c => [c.name, c.rect.map(Math.round)])))
  check(`${name}: and at least 44 points`, keys.every(c => c && c.rect[2] >= 44 && c.rect[3] >= 44), JSON.stringify(keys.map(c => c && [c.name, c.rect.slice(2)])))
  await t.shot(`${name}-player`)
  await t.close()
}

;(async () => {
  const b = await chromium.launch()
  const run = f => f().catch(e => check('finished', false, e.stack))
  await Promise.all([run(() => gestures(b)), run(() => clockRuns(b)), ...SIZES.map(s => run(() => viewport(b, s)))])
  await b.close()
  console.log(failed ? `${failed} failed` : 'all passed')
  process.exit(failed ? 1 : 0)
})()
