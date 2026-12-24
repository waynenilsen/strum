// Joins the host and the wasm module into one page. The host is plain ES modules with
// named imports, so each is inlined in dependency order in a scope of its own, with its import and
// export keywords taken off.
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
const strip = src => src.replace(/^import[\s\S]*?from\s+'[^']+'\n/gm, '').replace(/^export \{[^}]*\}\n/gm, '').replace(/^export /gm, '')
const js = '../pkg/ui/web/js/'
const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')
// One scope per file: two of them name things alike.
const mod = (path, out, needs = '') => `const {${out}} = (() => {\n${needs}${strip(read(path))}\nreturn {${out}}\n})()\n`
const names = src => [...src.matchAll(/^export (?:async )?(?:const|function) (\w+)/gm)].map(m => m[1]).join(',')
const part = p => mod(p, names(read(p)))
const wasm = gzipSync(readFileSync(new URL('../target/surface.wasm', import.meta.url)), { level: 9 }).toString('base64')
const code = `
${part(js + 'abi.js')}${part(js + 'trap.js')}${part(js + 'render.js')}${part(js + 'editor.js')}${part(js + 'window.js')}${part('strum.js')}
const packed = Uint8Array.from(atob(document.getElementById('wasm').textContent), c => c.charCodeAt(0))
const wait = document.getElementById('wait')
try {
  const bytes = await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  await start(bytes, document.getElementById('stage'), document.getElementById('screen'), document.getElementById('field'), 'live' in document.documentElement.dataset)
  wait.remove()
} catch (err) {
  wait.textContent = 'Strum could not start in this browser: ' + (err?.message ?? err)
  throw err
}
`
const script = `<script type="module">${code}</script>`
const page = read('page.html').replace('<!--SCRIPT-->', () => `<script id="wasm" type="text/plain">${wasm}</script>\n${script}`)
writeFileSync(new URL('../target/web/index.html', import.meta.url), page)
// For the Worker: the page, the page signed in, and the script's hash for the content policy.
const hash = `'sha256-${createHash('sha256').update(code).digest('base64')}'`
writeFileSync(new URL('../target/web/page.js', import.meta.url), `export const demo = ${JSON.stringify(page)}\nexport const live = demo.replace('<html', '<html data-live')\nexport const scripts = ${JSON.stringify(hash)}\n`)
console.log(`target/web/index.html ${(page.length / 1024).toFixed(0)} KB`)
