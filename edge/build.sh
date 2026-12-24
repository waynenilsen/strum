#!/usr/bin/env bash
# Builds the Worker's two halves: edge.blood, and the page it serves.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p target/web
blood build strum.edge --cdylib --target wasm32-unknown-unknown -o target/edge.wasm
web/build.sh
