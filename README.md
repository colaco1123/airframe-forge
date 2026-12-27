# Airframe Forge

Type in your dimensions, get a 3D printable RC aircraft. Everything runs in the browser: no account, no server, no install.

![Airframe Forge](docs/screenshot.png)

## What it does

- **Five layouts:** pod and boom glider, full fuselage glider, RC plane, delta wing, flying wing. Conventional, T and V tails.
- **Your parts:** battery, flight controller (with mounting holes), GPS, receiver, camera, servos, motor, ESC, payload. Start from a common part or enter caliper measurements and save them as your own part.
- **Your wing:** span, three chords, sweep, dihedral, washout, 2138 airfoils, any NACA 4 or 5 digit code, or an uploaded `.dat` file.
- **Your controls:** aileron and elevon size and position, and three hinge types: print in place, wire pin, or bevel.
- **Live numbers:** weight, CG, neutral point, static margin, stall, glide, spar and joiner strength. The wing is placed so the aircraft balances.
- **Your printer:** the aircraft is split to fit the print volume, with alignment pins, spar holes and glue sleeves.
- **Files:** STEP assembly, STEP and STL per part, 3MF print plates, parts list and a build guide.

## Run it

```
python3 -m http.server 8080
```

Open http://localhost:8080. Any static host works, including GitHub Pages: in the repository settings, open Pages and deploy from the `main` branch.

## Test it

```
node tests/fuzz.mjs          # random inputs through the design code
node tests/run.mjs           # builds 27 aircraft and checks every solid, several minutes
node tests/run.mjs 1/4       # one quarter of that
```

The checks: every solid is valid, in one piece, watertight, and fits the chosen print bed.

## How it works

| File | Job |
| --- | --- |
| `js/schema.js` | Every input, the parts library, the starting aircraft |
| `js/design.js` | Geometry, layout, weight, balance, aerodynamics, warnings |
| `js/cad.js` | Builds the solids with OpenCascade |
| `js/exports.js` | STL, 3MF, plate layout, parts list, build guide |
| `js/worker.js` | Runs the CAD kernel off the main thread |
| `js/preview.js`, `js/view.js` | Live preview and 3D view |
| `js/app.js` | The page |

To add an input, add one line to `js/schema.js` and use it in `design.js` or `cad.js`. To add a part, add one line to `LIB`.

## Limits

- Weight and performance are estimates. Always balance the finished aircraft by hand.
- Nothing here has been printed or flown yet. Print one short hinge section first.
- Library part sizes are typical values. Measure yours, above all flight controller hole spacing.
- Strength checks cover the spar and wing joiners only, not landing loads or flutter.

## Credits

[OpenCascade](https://dev.opencascade.org/) through [replicad](https://replicad.xyz/) (kernel build under LGPL 2.1), [NeuralFoil](https://github.com/peterdsharpe/NeuralFoil) and [AeroSandbox](https://github.com/peterdsharpe/AeroSandbox) airfoil data (MIT), [UIUC airfoil database](https://m-selig.ae.illinois.edu/ads/coord_database.html), [three.js](https://threejs.org/) and [JSZip](https://stuk.github.io/jszip/) (MIT). Licence texts are in `vendor/licenses`. The code in this repository is MIT.
