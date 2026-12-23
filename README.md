# Strum

A touch-first Spotify client in [Blood](https://github.com/anomalyco/blood). [Riff](https://github.com/Diegovsky/riff)
was the reference for features and for which API routes to call; none of its code is used.

**It doesn't talk to Spotify yet.** The routes and payloads are written and tested against sample
JSON (`core/wire.blood`), but sign-in and the network aren't. Both builds run on a made-up library.

| Folder | What's in it |
| --- | --- |
| `core` | State, behavior, screens, icons and Spotify's request and response shapes. No I/O. |
| `app` | The native Linux app |
| `web` | The same app as WebAssembly in one HTML page, for trying it on a phone |
| `pkg/ui`, `pkg/abi` | Blood v0.0.21's UI packages (MIT, see their `LICENSE`), extended for touch |

## Building

Needs Blood 0.0.21. The native app also needs wgpu-native v29, FreeType, HarfBuzz, Fontconfig,
Wayland, XCB and xkbcommon; the web build needs `wasm-ld`, and Node to pack the page.

```sh
blood build strum.native.main -o target/strum
web/build.sh                      # writes target/web/index.html
blood test core/wire_tests.blood
node web/touch_test.cjs           # real touch events, ten screen sizes; needs Playwright
```

## Touch

Upstream Blood ignores touchscreens on Wayland. `pkg/ui/linux/touch_linux.c` adds them: a tap taps,
a vertical drag scrolls and flings, a sideways drag reaches the control under it. `web/strum.js`
follows the same rules and is what the touch tests exercise. The Wayland version compiles but hasn't
been run on a touchscreen.
