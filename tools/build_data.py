"""Build data/airfoils.json and js/nf-weights.js.

Usage: pip download aerosandbox neuralfoil, unzip both wheels into DIR, then
python tools/build_data.py DIR
The coordinates come from the UIUC database as packaged by AeroSandbox (MIT),
the network from NeuralFoil (MIT).
"""
import base64, json, pathlib, sys
import numpy as np

src = pathlib.Path(sys.argv[1]); out = pathlib.Path(__file__).resolve().parent.parent
N = 41
X = (1 - np.cos(np.linspace(0, np.pi, N))) / 2
foils, skipped, why = {}, 0, {}
for f in sorted((src / "aerosandbox/geometry/airfoil/airfoil_database").glob("*.dat")):
    try:
        pts = []
        for line in f.read_text(errors="ignore").splitlines()[1:]:
            t = line.replace(",", " ").split()
            if len(t) == 2:
                try: p = [float(t[0]), float(t[1])]
                except ValueError: continue
                if abs(p[0]) < 1.5 and abs(p[1]) < 1: pts.append(p)
        P = np.array(pts)
        if len(P) < 18: raise ValueError('few points')
        te = (P[0] + P[-1]) / 2
        i = int(np.argmax(((P - te) ** 2).sum(1)))
        le = P[i]; v = te - le; c = np.hypot(*v); co, si = v / c
        Q = np.c_[((P - le) @ [co, si]), ((P - le) @ [-si, co])] / c
        up, lo = Q[: i + 1][::-1], Q[i:]
        if up[:, 1].mean() < lo[:, 1].mean(): up, lo = lo, up
        for s in (up, lo):
            if len(s) < 7 or np.any(np.diff(s[:, 0]) < -0.004) or s[-1, 0] < .97: raise ValueError('order')
        from scipy.interpolate import PchipInterpolator
        def res(s):
            x = np.sqrt(np.clip(s[:, 0], 0, None)); keep = np.r_[True, np.diff(np.maximum.accumulate(x)) > 1e-6]
            x, y = x[keep], s[:, 1][keep]
            return PchipInterpolator(x, y)(np.clip(np.sqrt(X), x[0], x[-1]))
        yu, yl = res(up), res(lo); yu[0] = yl[0] = 0
        t = yu - yl
        if t[1:-5].min() < 0.0008 or t.min() < -0.0005 or not .03 < t.max() < .3: raise ValueError('thickness')
        foils[f.stem.lower()] = [int(round(v * 1e5)) for v in np.r_[yu, yl]]
    except Exception as e:
        skipped += 1; why[repr(e)[:60]] = why.get(repr(e)[:60], []) + [f.stem]
(out / "data").mkdir(exist_ok=True)
(out / "data/airfoils.json").write_text("{\n" + ",\n".join(json.dumps(k) + ":" + json.dumps(v, separators=(",", ":")) for k, v in foils.items()) + "\n}\n")
print(len(foils), "airfoils,", skipped, "skipped", {k: (len(v), v[:6]) for k, v in why.items()})

d = np.load(src / "neuralfoil/models/nn-medium.npz")
L = sum(k.startswith("weight_") for k in d.files); arr, shapes = [], []
for i in range(L):
    w, b = d[f"weight_{i}"], d[f"bias_{i}"]
    if i == L - 1: w, b = w[:6], b[:6]
    shapes.append(list(w.shape)); arr += [w.ravel(), b.ravel()]
raw = np.concatenate(arr).astype("<f4").tobytes()
(out / "js/nf-weights.js").write_text(
    "// NeuralFoil 0.4.6 medium network (MIT, Peter Sharpe), scalar outputs only.\n"
    f"export const shapes = {json.dumps(shapes)};\nexport const b64 = '{base64.b64encode(raw).decode()}';\n")
