# Strum

A touch-first Spotify client in [Blood](https://github.com/anomalyco/blood). [Riff](https://github.com/Diegovsky/riff)
was the reference for features and for which API routes to call; none of its code is used.

The hosted web version signs in to Spotify and controls whatever is playing; it makes no sound itself.
**The native app doesn't talk to Spotify yet** and runs on a made-up library, as does the web demo.

| Folder | What's in it |
| --- | --- |
| `core` | State, behavior, screens, icons and Spotify's request and response shapes. No I/O. |
| `app` | The native Linux app |
| `web` | The same app as WebAssembly in one HTML page, for trying it on a phone |
| `edge` | The Cloudflare Worker that hosts the web version: sign-in, token refresh and an API proxy |
| `pkg/ui`, `pkg/abi` | Blood v0.0.21's UI packages (MIT, see their `LICENSE`), extended for touch |

## Building

Needs Blood 0.0.21. The native app also needs wgpu-native v29, FreeType, HarfBuzz, Fontconfig,
Wayland, XCB and xkbcommon; the web build needs `wasm-ld`, and Node to pack the page.

```sh
blood build strum.native.main -o target/strum
web/build.sh                      # writes target/web/index.html
blood test core/wire_tests.blood
blood test core/reply_tests.blood
blood test edge/edge_tests.blood
node web/touch_test.cjs           # real touch events, ten screen sizes; needs Playwright
edge/build.sh && node edge/login_test.cjs   # the Worker against a stand-in Spotify; needs miniflare 4
```

## Hosting

```sh
edge/build.sh && npx wrangler deploy -c edge/wrangler.jsonc
```

Change the hostname in `edge/wrangler.jsonc` to your own. Each person signs in with the Client ID of a
Spotify app they've made, whose redirect URI is `https://<hostname>/callback`; the sign-in page has the
steps. There's no secret and no database: tokens stay in HttpOnly cookies in that person's browser, and
pass through the Worker on their way to Spotify. The Worker's logic is `edge/edge.blood`; `worker.js`
only carries bytes, because Workers have to start in JavaScript.

## Touch

Upstream Blood ignores touchscreens on Wayland. `pkg/ui/linux/touch_linux.c` adds them: a tap taps,
a vertical drag scrolls and flings, a sideways drag reaches the control under it. `web/strum.js`
follows the same rules and is what the touch tests exercise. The Wayland version compiles but hasn't
been run on a touchscreen.
