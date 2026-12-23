#!/usr/bin/env bash
# Builds target/web/index.html: the demo as one page, with the wasm module inside it.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p target/web
blood build strum.web --cdylib --target wasm32-unknown-unknown -o target/surface.wasm
node web/pack.mjs
