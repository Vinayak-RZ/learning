"""Process optimisation on a made-up tempering line (numpy only).

One decision: tempering temperature x (550-700 °C). Hotter means a faster line and more
profit per hour, but softer steel; the spec is hardness >= 265 HB. Four strategies:
  model  - optimise a (biased) model once and run there
  rto    - real-time optimisation with a constraint-value modifier (bias update)
  bo     - Bayesian optimisation, constrained expected improvement
  safe   - a simplified safe BO: only try points the GP is sure are in spec
Plus the by-hand Lagrange/KKT solution and its shadow price.

Run:  python3 optim-exercise.py
"""
import math
import numpy as np

XMIN, XMAX, X0 = 550.0, 700.0, 600.0
GRID = np.linspace(XMIN, XMAX, 151)


def z(x):
    return (x - XMIN) / (XMAX - XMIN)


def profit_true(x):
    s = z(x)
    return 1000 + 1200 * s - 500 * s * s          # €/h


def hard_true(x):
    s = z(x)
    return 340 - 70 * s - 30 * s * s              # HB


def hard_model(x, bias):
    return hard_true(x) + bias - 8 * z(x)         # optimistic by (bias - 8z)


def true_optimum(spec):
    xs = np.arange(XMIN, XMAX + 1e-9, 0.05)
    ok = xs[hard_true(xs) >= spec]
    return ok[np.argmax(profit_true(ok))]


def model_optimum(bias, eps, spec, backoff):
    xs = np.arange(XMIN, XMAX + 1e-9, 0.05)
    ok = xs[hard_model(xs, bias) + eps >= spec + backoff]
    return ok.max() if len(ok) else XMIN           # profit rises with x, so the best is the hottest allowed


def gp_fit(X, Y, ell, sf, sn):
    X, Y = np.asarray(X), np.asarray(Y)
    m = Y.mean()
    k = lambda a, b: sf ** 2 * np.exp(-0.5 * ((a[:, None] - b[None, :]) / ell) ** 2)
    K = k(X, X) + sn ** 2 * np.eye(len(X))
    L = np.linalg.cholesky(K)
    alpha = np.linalg.solve(L.T, np.linalg.solve(L, Y - m))

    def predict(xs):
        ks = k(np.asarray(xs, float), X)
        mu = m + ks @ alpha
        v = np.linalg.solve(L, ks.T)
        sd = np.sqrt(np.maximum(1e-9, sf ** 2 - (v ** 2).sum(0)))
        return mu, sd
    return predict


Phi = np.vectorize(lambda v: 0.5 * (1 + math.erf(v / math.sqrt(2))))
phi = lambda v: np.exp(-0.5 * v * v) / math.sqrt(2 * math.pi)


def run(method, bias=10.0, noise=2.0, trials=12, spec=265.0, backoff=0.0, seed=11):
    rng = np.random.default_rng(seed)
    measure = lambda x: (x, profit_true(x) + 6 * noise * rng.standard_normal(), hard_true(x) + noise * rng.standard_normal())
    runs = []
    if method == "model":
        x = model_optimum(bias, 0.0, spec, backoff)
        runs = [measure(x) for _ in range(trials)]
    elif method == "rto":
        x, eps = X0, 0.0
        for _ in range(trials):
            r = measure(x); runs.append(r)
            eps += 0.8 * ((r[2] - hard_model(x, bias)) - eps)
            x = model_optimum(bias, eps, spec, backoff)
    else:
        runs.append(measure(X0))
        for _ in range(trials - 1):
            X = [r[0] for r in runs]
            gp_p = gp_fit(X, [r[1] for r in runs], 25, 300, max(6 * noise, 3))
            gp_h = gp_fit(X, [r[2] for r in runs], 25, 40, max(noise, 0.5))
            mp, sp = gp_p(GRID)
            mh, sh = gp_h(GRID)
            feas = [r[1] for r in runs if r[2] >= spec]
            best = max(feas) if feas else min(r[1] for r in runs)
            if method == "bo":
                zz = (mp - best) / sp
                score = ((mp - best) * Phi(zz) + sp * phi(zz)) * Phi((mh - spec) / sh)
            else:
                score = np.where(mh - 2 * sh >= spec + backoff, mp + 2 * sp, -np.inf)
            x = GRID[np.argmax(score)] if np.isfinite(score).any() else runs[-1][0]
            runs.append(measure(x))
    x_opt = true_optimum(spec)
    p_opt = profit_true(x_opt)
    off = sum(hard_true(r[0]) < spec for r in runs)
    if method in ("bo", "safe"):
        feas = [r for r in runs if r[2] >= spec]
        rec = max(feas, key=lambda r: r[1])[0] if feas else X0
    else:
        rec = runs[-1][0]
    value = lambda x: profit_true(x) - (600 if hard_true(x) < spec else 0)
    lost = sum(p_opt - value(r[0]) for r in runs)
    return dict(off=off, rec=rec, rec_hard=hard_true(rec), gap=(p_opt - profit_true(rec)) / p_opt, lost=lost,
                xs=[round(r[0]) for r in runs])


if __name__ == "__main__":
    x_opt = true_optimum(265)
    print(f"True optimum: {x_opt:.1f} °C, profit {profit_true(x_opt):.0f} €/h, hardness {hard_true(x_opt):.1f} HB\n")
    cases = [
        ("1 model, bias 0", dict(method="model", bias=0)),
        ("2 model, bias 10", dict(method="model")),
        ("3 RTO, back-off 3", dict(method="rto", backoff=3)),
        ("3b RTO, back-off 0", dict(method="rto")),
        ("4 BO (constrained EI)", dict(method="bo")),
        ("5 safe BO", dict(method="safe")),
        ("6 RTO, noise 6", dict(method="rto", noise=6)),
    ]
    print(f"{'case':24s} {'off-spec':>8s} {'final °C':>8s} {'final HB':>8s} {'gap %':>6s} {'cost €':>7s}  setpoints tried")
    for name, kw in cases:
        r = run(**kw)
        print(f"{name:24s} {r['off']:8d} {r['rec']:8.1f} {r['rec_hard']:8.1f} {100 * r['gap']:6.2f} {r['lost']:7.0f}  {r['xs']}")

    print("\nBy hand: maximise P(s) = 1000 + 1200 s - 500 s^2  s.t.  H(s) = 340 - 70 s - 30 s^2 >= 265")
    s = (-70 + math.sqrt(70 ** 2 + 4 * 30 * 75)) / 60
    mu = (1200 - 1000 * s) / (70 + 60 * s)
    print(f"  active constraint: s = {s:.4f} -> x = {550 + 150 * s:.1f} °C, P = {1000 + 1200 * s - 500 * s * s:.1f} €/h")
    print(f"  multiplier (shadow price) mu = {mu:.3f} €/h per HB of spec")
    print("\nRTO by hand (no noise, full update, bias 10):")
    x, eps = X0, 0.0
    for k in range(4):
        eps = hard_true(x) - hard_model(x, 10)
        x_new = model_optimum(10, eps, 265, 0)
        print(f"  run {k + 1}: at {x:.1f} °C measured {hard_true(x):.1f} HB, model said {hard_model(x, 10):.1f}, eps = {eps:.2f} -> next {x_new:.1f} °C")
        x = x_new
