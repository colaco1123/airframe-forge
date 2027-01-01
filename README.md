# Airframe Forge

Type in your dimensions, get a 3D printable RC aircraft. Everything runs in the browser: no account, no server, no install.

![Airframe Forge](docs/screenshot.png)

## What it does

- **Five layouts:** pod and boom glider, full fuselage glider, RC plane, delta wing, flying wing. Conventional, T and V tails.
- **Your parts:** battery, flight controller (with mounting holes), GPS, receiver, camera, servos, motor, ESC, payload. Start from a common part or enter caliper measurements and save them as your own part.
- **Your wing:** span, three chords, sweep, dihedral, washout, 2138 airfoils, any NACA 4 or 5 digit code, or an uploaded `.dat` file.
- **Your controls:** aileron and elevon size and position, and three hinge types: print in place, wire pin, or bevel.
- **Live numbers:** weight, CG, neutral point, static margin, stall, glide, spar and joiner strength. The wing is placed so the aircraft balances.
- **Three ways to make it:** print everything, cut the wing (and tail) from foam blocks with a hot wire, or cut the whole aircraft from flat Depron sheet.
- **Hot wire foam:** G-code for 4 axis machines, or printed templates for a hand bow. Kerf, washout, spar slots, blank sizes and covering weight are worked out.
- **Depron sheet:** every part as a flat DXF, nested on your sheet size, with plywood for the strong points. Folded, stepped or single sheet wings. Also SVG, and a full size A4 PDF for cutting by knife.
- **Flight simulator:** fly the exact design before you build it. RC radio over USB, gamepad, keyboard or touch sticks. Angle, Horizon, Acro, Manual and Cruise modes. Pilot, FPV, chase and five more cameras. Four places with wind, slope lift and thermals, a ring course and spot landing.
- **Help on every option:** hover, tab to it, or tap the question mark.
- **Your printer:** the aircraft is split to fit the print volume, with alignment pins, spar holes and glue sleeves.
- **Files:** STEP assembly, STEP and STL per part, 3MF print plates, G-code, DXF, parts list and a build guide.

## Run it

```
python3 -m http.server 8080
```

Open http://localhost:8080. Any static host works, including GitHub Pages: in the repository settings, open Pages and deploy from the `main` branch.

## Fly it

Press **Simulate**. Keys: arrows steer, W and S throttle, A and D yaw, Space launch, R start again, C camera, M mode, P pause, Esc leave.

For an RC radio: connect it with a USB data cable, choose USB Joystick (HID) on the radio, move a stick, then press **Set up radio** once. It learns the channels, directions and travel, and can use a switch for the flight mode. Chrome and Edge work best.

The simulator has no flight model of its own to tune. It cuts the wing and tail of your design into strips and uses their real airfoils, chords, sweep, dihedral, washout, control surfaces, weight, balance, motor and battery, so changing any of those changes how it flies.

## Test it

```
npm test                     # all of the tests below
node tests/native.mjs        # the WebAssembly NeuralFoil core against the JavaScript one
node tests/fuzz.mjs          # random inputs through the design code
node tests/foam.mjs          # replays the hot wire G-code and compares it with the wing
node tests/tips.mjs          # every option and choice has a description
node tests/flight.mjs        # flies every starting aircraft, compares glide, stall and trim with the design, and checks that every wing setting matters
node tests/radio.mjs         # the guided radio setup with 40 made-up radios
node tests/sheet.mjs         # builds 16 flat sheet aircraft: outlines match the solids, nothing overlaps on a sheet
node tests/run.mjs           # builds 35 aircraft and checks every solid, several minutes
node tests/run.mjs 1/4       # one quarter of that
```

The checks: every solid is valid, in one piece, watertight, and fits the chosen print bed.

## Native NeuralFoil core

`design()` runs after every change to an input, and most of its time goes into NeuralFoil: each call
builds four polars (root and tip airfoil, two passes for the trim speed), and each polar evaluates a
10 layer, 92 wide residual network 50 times (25 angles, each with the mirrored airfoil). The network
is now written in C++ (`native/src/nf_core.cpp`) and compiled to an 8 kB freestanding WebAssembly
module, `js/nf-core.wasm`, with SIMD. It evaluates the whole polar as one batch.

Why this part. `node scripts/profile.mjs mini` times every stage on one aircraft (NEURALFOIL_JS=1
for the JavaScript path). With JavaScript NeuralFoil, `design()` took 33 ms and the network alone
accounts for about 23 ms of it (4 polars at 5.8 ms each, from the table below). The rest of the
pipeline either already runs in OpenCascade (the CAD build, 13.7 s, and its meshing, 1.0 s), runs
once per download (STL 85 ms for all parts; 3MF 342 ms, of which 101 ms is the XML text and the rest
JSZip's DEFLATE), or is too small to matter (mass, volume and centroid from the meshes 3.2 ms,
plate packing 3.9 ms).

Same numbers, bit for bit. The kernel keeps the JavaScript summation order (bias first, then each
product in column order, rounded after every operation) and is built with `-ffp-contract=off`, so no
multiply and add are fused. SIMD lanes hold different samples, never parts of one sum. The outputs
are identical to `net()` in `js/neuralfoil.js`, and `tests/native.mjs` checks that with exact
comparison on 297 polars, 126 whole designs and raw batches up to 513 rows. Because the two paths
agree exactly, the page never waits for the module: everything runs in JavaScript until it has
loaded, and stays there if it fails to load or fails its self check against `net()`.

Build and test:

```
cmake -S native -B native/build && cmake --build native/build && ctest --test-dir native/build
sh native/build-wasm.sh      # rebuilds js/nf-core.wasm, needs clang 18 with wasm-ld
node scripts/bench-neuralfoil.mjs
```

The ctest suite compares the tiled kernel with a plain reference on random networks of several
shapes and batch sizes (bit for bit), checks the activation against long double arithmetic, checks
shape validation and the arena, and runs the shipped weights from `js/nf-weights.js` against outputs
printed by the JavaScript. The build is byte reproducible: CI rebuilds the module with clang 18 and
fails if it differs from the committed file, then runs `npm test` on the rebuilt one.

Benchmark, `node scripts/bench-neuralfoil.mjs` on node 22.24, Intel Xeon 2.6 GHz. Median of 9 runs,
each run long enough to last about 100 ms.

| Call | JavaScript, ms | WebAssembly, ms | Speedup |
| --- | ---: | ---: | ---: |
| network, 1 row | 0.114 | 0.049 | 2.3x |
| network, 50 rows (one polar) | 5.808 | 0.631 | 9.2x |
| network, 256 rows | 29.125 | 3.140 | 9.3x |
| polar(), 25 angles | 6.086 | 0.871 | 7.0x |
| design(), Mini motor glider, 882 mm | 26.227 | 5.110 | 5.1x |
| design(), Thermal glider, 1.5 m | 26.425 | 5.494 | 4.8x |
| design(), Mapping glider, 1.8 m | 26.895 | 6.320 | 4.3x |
| design(), Boomless glider, 1.2 m | 26.294 | 5.805 | 4.5x |
| design(), RC trainer, 1.2 m | 28.175 | 7.543 | 3.7x |
| design(), Delta, 700 mm | 27.267 | 6.476 | 4.2x |
| design(), Flying wing, 1 m | 26.848 | 6.373 | 4.2x |

`tests/fuzz.mjs` (1200 designs) also gets faster: 11.7 s against 37.0 s with NEURALFOIL_JS=1, and 14.9 s
against 43.9 s on a second pair of runs, same machine, wall clock.

## How it works

| File | Job |
| --- | --- |
| `js/schema.js` | Every input, the parts library, the starting aircraft |
| `js/design.js` | Geometry, layout, weight, balance, aerodynamics, warnings |
| `js/cad.js` | Builds the solids with OpenCascade |
| `js/exports.js` | STL, 3MF, plate layout, parts list, build guide |
| `js/foam.js` | Hot wire paths, G-code and templates |
| `js/sheet.js` | Flat sheet parts, nesting, DXF, SVG and PDF |
| `js/simulator.js` | The simulator screen: cameras, display, sound, tasks |
| `js/flight.js`, `js/air.js` | Flight physics and flight controller, wind and ground |
| `js/radio.js`, `js/world.js`, `js/simopts.js` | Controls, scenery, simulator settings |
| `js/tips.js` | The description of every option |
| `js/worker.js` | Runs the CAD kernel off the main thread |
| `js/neuralfoil.js`, `js/nf-native.js` | Airfoil polars from NeuralFoil, on `js/nf-core.wasm` when it loads |
| `native/` | C++ source of `js/nf-core.wasm`, with its tests |
| `js/preview.js`, `js/view.js` | Live preview and 3D view |
| `js/app.js` | The page |

To add an input, add one line to `js/schema.js` and use it in `design.js` or `cad.js`. To add a part, add one line to `LIB`.

## Limits

- Weight and performance are estimates. Always balance the finished aircraft by hand.
- Nothing here has been printed or flown yet. Print one short hinge section first.
- No foam or Depron part has been cut yet either. Cut a scrap piece first, and never cut PVC foam with heat or a laser.
- Flat sheet wings are estimated from the nearest smooth airfoil with extra drag, so their flight numbers are rough.
- The simulator uses the same estimates, and leaves out flex, flutter and damage. A design that flies there still needs a careful first flight.
- Library part sizes are typical values. Measure yours, above all flight controller hole spacing.
- Strength checks cover the spar and wing joiners only, not landing loads or flutter.

## Credits

[OpenCascade](https://dev.opencascade.org/) through [replicad](https://replicad.xyz/) (kernel build under LGPL 2.1), [NeuralFoil](https://github.com/peterdsharpe/NeuralFoil) and [AeroSandbox](https://github.com/peterdsharpe/AeroSandbox) airfoil data (MIT), [UIUC airfoil database](https://m-selig.ae.illinois.edu/ads/coord_database.html), [three.js](https://threejs.org/) and [JSZip](https://stuk.github.io/jszip/) (MIT). Licence texts are in `vendor/licenses`. The code in this repository is MIT.
