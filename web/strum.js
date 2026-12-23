// The browser host for Strum: steps the wasm surface, paints its frame on one 2D canvas, and turns
// fingers into the same events as pkg/ui/linux/touch_linux.c.
import { openWindow } from '../pkg/ui/web/js/window.js'
import { drawQuads2d, decodeHalf } from '../pkg/ui/web/js/render.js'
import { bindEditor } from '../pkg/ui/web/js/editor.js'
import { STRIDE, QUAD, EV, A11Y_ACT, ROLE } from '../pkg/ui/web/js/abi.js'

const TAU = Math.PI * 2
const COVERS = 10, SIDE = 320
const CLOCK_KEY = 0xe000
const EXTERNAL = 0x80000000
const PRECISE = 0x00400000

// ---- painting ------------------------------------------------------------------------------
const srgb = c => Math.round(255 * (c <= 0 ? 0 : c >= 1 ? 1 : c < 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055))
function ink(d, p) {
  const h = i => decodeHalf(d.getUint16(p + i, true)), a = Math.min(1, h(6))
  return a > 0 ? `rgba(${srgb(h(0) / a)},${srgb(h(2) / a)},${srgb(h(4) / a)},${a})` : null
}
const view = b => new DataView(b.buffer, b.byteOffset, b.byteLength)
const f32 = (d, p, i) => d.getFloat32(p + i * 4, true)
const u32 = (d, p) => d.getUint32(p, true)

function clipTo(ctx, x, y, w, h, r) {
  if (!x && !y && !w && !h) return
  ctx.beginPath()
  if (r && r.some(v => v > 0)) ctx.roundRect(x, y, w, h, r)
  else ctx.rect(x, y, w, h)
  ctx.clip()
}
function clipSlot(ctx, clips, slot) {
  if (slot === 0xffffffff || (slot + 1) * STRIDE.clip > clips.byteLength) return
  const p = slot * STRIDE.clip, at = i => f32(clips, p, i)
  clipTo(ctx, at(0), at(1), at(2), at(3), [at(4), at(5), at(6), at(7)])
}

// Where each layer (base, then overlay) and band has something to draw.
function inventory(frame, planes) {
  const keys = new Set()
  const add = (over, band) => keys.add((over ? 256 : 0) + band)
  for (const [d, stride, n, at] of planes) for (let i = 0; i < n; i++) {
    const f = u32(d, i * stride + at)
    add(f & 4, (f >>> 8) & 255)
  }
  for (const r of frame.runs) add(r.overlay, r.band)
  return [...keys].sort((a, b) => a - b)
}

function paintTri(ctx, d, p) {
  const fill = ink(d, p + 24)
  if (!fill) return
  ctx.fillStyle = fill
  ctx.beginPath()
  ctx.moveTo(f32(d, p, 0), f32(d, p, 1)); ctx.lineTo(f32(d, p, 2), f32(d, p, 3)); ctx.lineTo(f32(d, p, 4), f32(d, p, 5))
  ctx.fill()
}
function paintStroke(ctx, d, p) {
  const color = ink(d, p + 40)
  if (!color) return
  const v = i => f32(d, p, i)
  ctx.strokeStyle = color
  ctx.lineWidth = v(6) * 2
  ctx.lineCap = u32(d, p + 56) & 1 ? 'round' : 'butt'
  ctx.beginPath()
  if (u32(d, p + 60) === 2) {
    const sweep = v(3) - v(2)
    ctx.arc(v(0), v(1), v(4), v(2), Math.abs(sweep) >= TAU - 1e-3 ? v(2) + TAU : v(3), sweep < 0)
  } else {
    ctx.moveTo(v(0), v(1)); ctx.quadraticCurveTo(v(2), v(3), v(4), v(5))
  }
  ctx.stroke()
}

const WEIGHT = { 0: 400, 1: 500, 2: 600, 3: 700, 5: 300 }
const cut = new Map() // text already fitted to a width
function fit(ctx, text, w) {
  const key = `${ctx.font}|${Math.round(w)}|${text}`
  let got = cut.get(key)
  if (got === undefined) {
    // A label that hugs its text was measured by an estimate, so let it be a little out.
    if (ctx.measureText(text).width <= w * 1.12 + 1) got = text
    else {
      let lo = 0, hi = text.length
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ctx.measureText(text.slice(0, m) + '…').width <= w) lo = m; else hi = m - 1 }
      got = text.slice(0, lo).trimEnd() + '…'
    }
    if (cut.size > 2000) cut.clear()
    cut.set(key, got)
  }
  return got
}
function wrap(ctx, text, w) {
  const lines = ['']
  for (const word of text.split(' ')) {
    const last = lines[lines.length - 1], next = last ? last + ' ' + word : word
    if (last && ctx.measureText(next).width > w) lines.push(word)
    else lines[lines.length - 1] = next
  }
  return lines
}
function paintText(ctx, r) {
  ctx.font = `${WEIGHT[r.face] ?? 400} ${r.size}px Inter, system-ui, sans-serif`
  ctx.textAlign = ['left', 'center', 'right'][r.align] ?? 'left'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = r.ink
  const x = r.x + r.align * r.w / 2
  if (r.h > r.size * 2.2) {
    const lines = wrap(ctx, r.text, r.w), step = r.size * 1.36
    lines.forEach((line, i) => ctx.fillText(line, x, r.y + step * (i + 0.5)))
  } else ctx.fillText(fit(ctx, r.text, r.w), x, r.y + r.h / 2)
}

function paint(ctx, frame, w, h, scale, covers) {
  const q = view(frame.quads), t = view(frame.tris), im = view(frame.images), st = view(frame.strokes), clips = view(frame.clips)
  const at = () => ctx.setTransform(scale, 0, 0, scale, 0, 0)
  const inBand = (f, key) => ((f & 4) ? 256 : 0) + ((f >>> 8) & 255) === key
  at()
  ctx.clearRect(0, 0, w, h)
  const each = (d, stride, n, flagAt, key, draw) => {
    for (let i = 0; i < n; i++) {
      const p = i * stride
      if (!inBand(u32(d, p + flagAt), key)) continue
      ctx.save(); draw(p); ctx.restore()
    }
  }
  const keys = inventory(frame, [[q, STRIDE.quad, frame.count, QUAD.flags], [t, STRIDE.tri, frame.triCount, 52], [im, STRIDE.image, frame.imageCount, 60], [st, STRIDE.stroke, frame.strokeCount, 56]])
  for (const key of keys) {
    drawQuads2d(ctx, frame, w, h, scale, key > 255 ? 'overlay' : 'base', false, key & 255)
    at()
    each(t, STRIDE.tri, frame.triCount, 52, key, p => { clipSlot(ctx, clips, u32(t, p + 48)); paintTri(ctx, t, p) })
    each(im, STRIDE.image, frame.imageCount, 60, key, p => {
      const flags = u32(im, p + 60), pic = covers[u32(im, p + 56) - EXTERNAL - 1]
      if (!pic) return
      if (flags & 32) clipSlot(ctx, clips, flags >>> 16)
      else clipTo(ctx, f32(im, p, 4), f32(im, p, 5), f32(im, p, 6), f32(im, p, 7))
      ctx.globalAlpha = Math.max(0, Math.min(1, decodeHalf(im.getUint16(p + 54, true))))
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(pic, f32(im, p, 0), f32(im, p, 1), f32(im, p, 2), f32(im, p, 3))
    })
    each(st, STRIDE.stroke, frame.strokeCount, 56, key, p => { clipSlot(ctx, clips, u32(st, p + 48)); paintStroke(ctx, st, p) })
    for (const r of frame.runs) {
      if ((r.overlay ? 256 : 0) + r.band !== key || !(r.w > 0 && r.h > 0)) continue
      ctx.save(); clipTo(ctx, ...r.bounds, r.radii); paintText(ctx, r); ctx.restore()
    }
  }
}

// ---- covers --------------------------------------------------------------------------------
async function readCovers(bytes) {
  // A second instance draws them, so that the running one never has to grow for it.
  const { instance: { exports: e } } = await WebAssembly.instantiate(bytes, {})
  e.__wasm_call_ctors?.()
  const size = SIDE * SIDE * 4, ptr = e.blood_alloc(size, 16) >>> 0, out = []
  for (let n = 0; n < COVERS; n++) {
    if (e.read_cover(n, ptr, size) !== SIDE) throw Error(`cover ${n} didn't draw`)
    const c = document.createElement('canvas')
    c.width = c.height = SIDE
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(e.memory.buffer, ptr, size).slice(), SIDE, SIDE), 0, 0)
    out.push(c)
  }
  return out
}

// ---- running -------------------------------------------------------------------------------
export async function start(bytes, stage, canvas, field) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const covers = await readCovers(bytes)
  let w = stage.clientWidth, h = stage.clientHeight, scale = 1, raf = 0, timer = 0, last = null
  const win = await openWindow(bytes, w, h, reduced)
  const ctx = canvas.getContext('2d')
  const slow = [] // paint times, for window.strum.stats()

  function send(kind = EV.tick, mods = 0, a = 0, b = 0) {
    const t0 = performance.now()
    last = win.step(t0, kind, mods, a, b)
    // The frame's planes point into wasm memory, so it's painted before anything else can step.
    paint(ctx, last, w, h, scale, covers)
    placeField(last)
    slow.push(performance.now() - t0); if (slow.length > 600) slow.shift()
    cancelAnimationFrame(raf); clearTimeout(timer); raf = timer = 0
    const wake = last.wakeup
    if (wake.kind === 'now') raf = requestAnimationFrame(() => send())
    else if (wake.kind === 'at') timer = setTimeout(() => send(), Math.max(0, wake.deadline - performance.now()))
    return last
  }
  const point = (kind, x, y) => send(kind, 0, Math.round(x * 16), Math.round(y * 16))

  function resize() {
    w = stage.clientWidth; h = stage.clientHeight
    scale = Math.min(3, devicePixelRatio || 1)
    canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale)
    send(EV.resize, 0, Math.round(w * 16), Math.round(h * 16))
  }

  // -- the search field: a real input over the drawn one, so the phone's own keyboard works ----
  let fieldId = null, syncField = null
  const commit = (...edit) => { const ok = win.edit(performance.now(), ...edit); send(); return ok }
  function placeField(frame) {
    const c = frame.controls.find(c => c.role === ROLE.textField)
    if (!c) { if (fieldId !== null) { fieldId = null; field.hidden = true; field.blur() } return }
    if (c.id !== fieldId) { fieldId = c.id; syncField = bindEditor(field, c.id, (id, op, a, z, text, rev) => commit(id, op, a, z, text, rev)) }
    field.hidden = false
    field.setAttribute('aria-label', c.name)
    const [x, y, cw, ch] = c.rect
    field.style.cssText = `left:${x}px;top:${y}px;width:${cw}px;height:${ch}px`
    syncField(c, frame)
  }
  field.addEventListener('focus', () => {
    if (fieldId !== null) send(EV.a11yAction, A11Y_ACT.focus, Number(BigInt.asIntN(32, fieldId)), Number(BigInt.asIntN(32, fieldId >> 32n)))
  })
  field.addEventListener('keydown', e => { if (e.key === 'Enter') field.blur() })

  // -- fingers and the mouse ------------------------------------------------------------------
  const SLOP = 10, STALE = 80, FLING_MIN = 60, FLING_MAX = 6000, FLING_TAU = 0.325
  let id = null, phase = 'none', x0 = 0, y0 = 0, x = 0, y = 0, vy = 0, seen = 0, rest = 0, flingV = 0, flingAt = 0, flingRaf = 0
  const scrollBy = dy => {
    dy += rest
    const fp = Math.round(dy * 16)
    rest = dy - fp / 16
    if (fp) send(EV.scroll, PRECISE, 0, fp)
  }
  const stopFling = () => { cancelAnimationFrame(flingRaf); const was = flingV !== 0; flingV = 0; return was }
  const leave = () => point(EV.move, -1, -1)
  function fling(now) {
    const dt = Math.max(0, now - flingAt) / 1000
    flingAt = now
    const keep = Math.exp(-dt / FLING_TAU)
    scrollBy(flingV * FLING_TAU * (1 - keep))
    flingV *= keep
    if (Math.abs(flingV) < 12) { flingV = 0; leave() } else flingRaf = requestAnimationFrame(fling)
  }
  const local = e => { const b = stage.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top] }
  stage.addEventListener('pointerdown', e => {
    if (e.target === field || phase !== 'none' || e.button !== 0) return
    e.preventDefault()
    if (document.activeElement === field) field.blur()
    const caught = stopFling()
    id = e.pointerId; stage.setPointerCapture(id)
    ;[x0, y0] = [x, y] = local(e)
    vy = rest = 0; seen = e.timeStamp
    point(EV.move, x, y)
    phase = caught ? 'scroll' : 'pressed'
    if (!caught) point(EV.down, x, y)
  })
  stage.addEventListener('pointermove', e => {
    if (phase === 'none') { if (e.pointerType === 'mouse') point(EV.move, ...local(e)); return }
    if (e.pointerId !== id) return
    const [px, py] = local(e)
    if (phase === 'pressed') {
      const dx = px - x0, dy = py - y0
      if (Math.hypot(dx, dy) < SLOP) return
      if (Math.abs(dy) > Math.abs(dx) && e.pointerType !== 'mouse') {
        phase = 'scroll'
        send(EV.blur)
        point(EV.move, x0, y0)
      } else phase = 'drag'
    }
    const dy = py - y
    if (phase === 'scroll') {
      const dt = (e.timeStamp - seen) / 1000
      if (dt > 0.0005) { const keep = Math.exp(-dt / 0.03); vy = vy * keep + dy / dt * (1 - keep); seen = e.timeStamp }
      scrollBy(dy)
    } else point(EV.move, px, py)
    x = px; y = py
  })
  function lift(e, cancelled) {
    if (e.pointerId !== id) return
    const was = phase
    id = null; phase = 'none'
    if (cancelled) { send(EV.blur); leave(); return }
    if (was === 'scroll') {
      if (e.timeStamp - seen < STALE && Math.abs(vy) > FLING_MIN) {
        flingV = Math.max(-FLING_MAX, Math.min(FLING_MAX, vy))
        flingAt = performance.now(); flingRaf = requestAnimationFrame(fling)
        return
      }
    } else point(EV.up, x, y)
    if (e.pointerType !== 'mouse') leave()
  }
  stage.addEventListener('pointerup', e => lift(e, false))
  stage.addEventListener('pointercancel', e => lift(e, true))
  stage.addEventListener('wheel', e => {
    e.preventDefault()
    const k = e.deltaMode === 1 ? 24 : 1
    point(EV.move, ...local(e))
    send(EV.scroll, PRECISE, Math.round(-e.deltaX * k * 16), Math.round(-e.deltaY * k * 16))
  }, { passive: false })
  addEventListener('keydown', e => { if (e.key === 'Escape' && e.target !== field) send(EV.key, 0, 27) })
  stage.addEventListener('contextmenu', e => e.preventDefault())

  new ResizeObserver(resize).observe(stage)
  resize()
  send(EV.key, 0, CLOCK_KEY)
  document.fonts?.ready.then(() => { cut.clear(); send() })

  window.strum = {
    frame: () => last,
    stats: () => { const s = [...slow].sort((a, b) => a - b); return { n: s.length, median: s[s.length >> 1], p95: s[Math.floor(s.length * 0.95)], max: s[s.length - 1] } },
  }
}
