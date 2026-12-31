#!/bin/sh
# Builds js/nf-core.wasm from native/src/nf_core.cpp: freestanding WebAssembly with SIMD,
# no imports, no C library. Usage: sh native/build-wasm.sh [output]
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=${1:-$here/../js/nf-core.wasm}
CXX=${WASM_CXX:-}
if [ -z "$CXX" ]; then for c in clang++-18 clang++; do command -v "$c" >/dev/null 2>&1 && CXX=$c && break; done; fi
[ -n "$CXX" ] || { echo "clang++ not found" >&2; exit 1; }
# -ffp-contract=off keeps every multiply and add separately rounded, as in JavaScript.
# Relative source path and no debug info keep the output free of machine specific strings.
cd "$here"
"$CXX" --target=wasm32 -std=c++17 -O3 -msimd128 -ffreestanding -fno-exceptions -fno-rtti \
  -ffp-contract=off -fno-math-errno -nostdlib -Iinclude src/nf_core.cpp -o "$out.tmp" \
  -Wl,--no-entry -Wl,--strip-all -Wl,-z,stack-size=65536 \
  -Wl,--export=nf_alloc -Wl,--export=nf_reset -Wl,--export=nf_load \
  -Wl,--export=nf_inputs -Wl,--export=nf_outputs -Wl,--export=nf_run
mv "$out.tmp" "$out"
echo "wrote $out ($(wc -c < "$out") bytes)"
