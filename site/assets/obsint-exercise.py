"""Observational vs interventional accuracy: matched-probe response gain.

Toy two-node furnace (gas temperature Tg, load temperature TL) under a PI loop
with an unmeasured, slowly drifting heat disturbance. Everything here is a
simulation; the numbers say nothing about any real plant.

Needs only numpy.  Run:  python3 obsint-exercise.py
"""
import numpy as np

P, HA, UA, CG, CL = 8.0, 2.0, 1.0, 12.0, 60.0   # plant constants, dt = 1 min
UMAX = 40.0                                      # valve limit (+/- around trim)

def plant_step(x, u, w, umax=UMAX):
    tg, tl = x
    u = np.clip(u, -umax, umax)
    return np.array([tg + (P * u - HA * (tg - tl) - UA * tg + w) / CG,
                     tl + HA * (tg - tl) / CL])

def simulate(n, seed, aprbs=0.0, setpoint_moves=False, umax=UMAX):
    """Closed-loop run. aprbs = amplitude of a planned dither added to the valve."""
    rng = np.random.default_rng(seed)
    x, integ, w = np.zeros(2), 0.0, 0.0
    r = np.zeros(n)
    if setpoint_moves:
        t, lvl = 0, 0.0
        while t < n:
            d = rng.integers(240, 600); r[t:t + d] = lvl; lvl = rng.uniform(-8, 8); t += d
    dz, t = np.zeros(n), 0
    while t < n:                                   # APRBS: random level, random dwell
        d = rng.integers(10, 40); dz[t:t + d] = rng.uniform(-1, 1) * aprbs; t += d
    Y, U, W, X = np.zeros(n), np.zeros(n), np.zeros(n), np.zeros((n, 2))
    for t in range(n):
        y = x[0] + rng.normal(0, 0.1)              # measured gas temperature
        e = r[t] - y; integ += e
        u = 1.0 * (e + integ / 6.0) + dz[t] + rng.normal(0, 0.3)
        Y[t], U[t], W[t], X[t] = y, u, w, x
        x = plant_step(x, u, w, umax)
        w = 0.97 * w + rng.normal(0, 8.0 * np.sqrt(1 - 0.97 ** 2))
    return dict(Y=Y, U=U, W=W, X=X, umax=umax)

NA, NB = 3, 2                                      # ARX orders

def fit_arx(Y, U):
    n = max(NA, NB)
    A = np.array([[Y[t - i] for i in range(NA)] + [U[t - i] for i in range(NB)] + [1.0]
                  for t in range(n, len(Y) - 1)])
    th, *_ = np.linalg.lstsq(A, Y[n + 1:], rcond=None)
    return th

def forecast(th, y_hist, u_hist, u_future):
    y, us, out = list(y_hist[-NA:]), list(u_hist[-(NB - 1):]) if NB > 1 else [], []
    for uk in u_future:
        us.append(uk)
        reg = [y[-1 - i] for i in range(NA)] + [us[-1 - i] for i in range(NB)] + [1.0]
        y.append(float(th @ reg)); out.append(y[-1])
    return np.array(out)

DELTAS = (-6.0, -2.0, 0.0, 2.0, 6.0)               # matched probes: offsets on the valve
H = 60                                             # horizon, minutes

def probe_window(model, D, t0, ctx):
    """Same state, same disturbance, different future inputs -> true and predicted."""
    Ys, Ps = [], []
    for dl in DELTAS:
        u = D['U'][t0:t0 + H] + dl
        x, ys = D['X'][t0].copy(), []
        for k in range(H):
            x = plant_step(x, u[k], D['W'][t0 + k], D['umax']); ys.append(x[0])
        th = model if model is not None else fit_arx(D['Y'][t0 - ctx:t0], D['U'][t0 - ctx:t0])
        Ys.append(ys); Ps.append(forecast(th, D['Y'][:t0 + 1], D['U'][:t0], u))
    return np.array(Ys), np.array(Ps)

def response_gain(pairs):
    """Pooled LS slope of predicted vs true differences about the per-step probe mean."""
    num = den = 0.0
    for Ys, Ps in pairs:
        dy, dp = Ys - Ys.mean(0), Ps - Ps.mean(0)
        num += (dp * dy).sum(); den += (dy * dy).sum()
    return num / den

def nominal_mae(pairs):
    i = DELTAS.index(0.0)
    return float(np.mean([np.abs(P_[i] - Y_[i]).mean() for Y_, P_ in pairs]))

def evaluate(model, D, nwin=60, seed=5, ctx=0):
    rng = np.random.default_rng(seed)
    lo = max(100, ctx)
    pairs = [probe_window(model, D, int(rng.integers(lo, len(D['Y']) - H - 1)), ctx)
             for _ in range(nwin)]
    return response_gain(pairs), nominal_mae(pairs)

if __name__ == "__main__":
    test = simulate(6000, 99)                      # held-out closed-loop operation
    print("1) Trained on loop data vs on APRBS-excited data (7 days each)")
    for name, kw in [("loop only", {}), ("loop + setpoint moves", {"setpoint_moves": True}),
                     ("APRBS +/-6", {"aprbs": 6}), ("APRBS +/-24", {"aprbs": 24})]:
        d = simulate(10080, 1, **kw)
        g, m = evaluate(fit_arx(d['Y'], d['U']), test)
        print(f"   {name:24s} gain {g:5.2f}   nominal MAE {m:4.2f} K")

    print("\n2) Context length x excitation amplitude (gain / MAE)")
    print("   amp   " + "".join(f"{l:>14s}" for l in ("6 h", "1 day", "3 days", "7 days")))
    for a in (0, 2, 6, 12, 24):
        cells = []
        for n in (360, 1440, 4320, 10080):
            d = simulate(n, 1, aprbs=a)
            g, m = evaluate(fit_arx(d['Y'], d['U']), test)
            cells.append(f"{g:5.2f} / {m:5.2f}")
        print(f"   {a:>3d}   " + "".join(f"{c:>14s}" for c in cells))

    print("\n3) Per-window linear identifier (refit on each window's own last 24 h)")
    for name, a in [("unexcited operation", 0), ("planned APRBS +/-6", 6)]:
        g, m = evaluate(None, simulate(6000, 7, aprbs=a), nwin=40, ctx=1440)
        print(f"   {name:24s} gain {g:5.2f}   nominal MAE {m:4.2f} K")

    print("\n4) Gain per operating mode (APRBS +/-6 model, 7 days)")
    d = simulate(10080, 1, aprbs=6)
    th = fit_arx(d['Y'], d['U'])
    for name, um in [("valve has headroom", UMAX), ("valve near its stop", 4.0)]:
        g, m = evaluate(th, simulate(6000, 99, umax=um))
        print(f"   {name:24s} gain {g:5.2f}   nominal MAE {m:4.2f} K")

    print("\n5) Abstain check: which knobs moved in the training data?")
    d = simulate(10080, 1)
    knobs = {"valve u": d['U'], "damper (never moved)": np.zeros_like(d['U'])}
    for k, v in knobs.items():
        s = float(np.std(v))
        print(f"   {k:22s} std {s:6.2f}  -> {'answer' if s > 0.5 else 'ABSTAIN'}")
