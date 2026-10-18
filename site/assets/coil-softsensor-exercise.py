"""
Soft sensors for the temperature you can't measure: practice set.

Companion to the lesson "Soft sensors: estimating the temperature you can't measure"
(site/topics/manufacturing/soft-sensors-hidden-temperature.html). Only needs numpy.

Made-up but physically shaped data. The wall of a steel coil in a bell furnace is heated from
both faces, so its coldest point (the cold spot) is the middle of the wall. The "true" cold
spot comes from a 1-D finite-difference conduction model whose effective conductivity rises
with temperature (radiation across the gaps between wraps). Every estimator only sees a noisy
surface thermocouple. Same random numbers and settings as the page's simulator
(coil-softsensor-sim.js), so the numbers match the sim.

Run:  python3 coil-softsensor-exercise.py      (about 10-20 seconds)
"""
import math
import numpy as np

RHO_C = 7850 * 600          # J/(m^3 K), steel density x specific heat
DT_OUT = 0.25               # h between logged samples
M = 12                      # grid segments across the half-wall
T0, T_END, COOL, HOLD_H = 30.0, 200.0, 40.0, 12.0
BAND, SOAK_TOL = 20.0, 0.5  # soak clock starts when the cold spot is within 20 C of hold
K_TRUE, L_BASE, NOISE = 23.5, 0.30, 2.0
TRAIN = [dict(ramp=45, hold=670), dict(ramp=60, hold=690), dict(ramp=75, hold=710)]
LAGS = [0, 8, 20]           # samples: now, 2 h ago, 5 h ago
MASK = 0xFFFFFFFF


# ---------------------------------------------------------------- random numbers (same as the JS sim)
def rng(seed):
    """mulberry32 + Box-Muller, bit-for-bit the generator the browser sim uses."""
    state = [seed & MASK]

    def imul(a, b):
        return (a * b) & MASK

    def u():
        state[0] = (state[0] + 0x6D2B79F5) & MASK
        t = state[0]
        t = imul(t ^ (t >> 15), t | 1)
        t = t ^ ((t + imul(t ^ (t >> 7), t | 61)) & MASK)
        return ((t ^ (t >> 14)) & MASK) / 4294967296

    def normal():
        u1 = u() or 1e-12
        return math.sqrt(-2 * math.log(u1)) * math.cos(2 * math.pi * u())
    return normal


# ---------------------------------------------------------------- the furnace and the coil
def programme(ramp, hold):
    """Surface temperature: ramp at `ramp` C/h, hold 12 h, cool at 40 C/h to 200 C."""
    t_up = (hold - T0) / ramp
    t_hold_end = t_up + HOLD_H
    t_end = t_hold_end + (hold - T_END) / COOL
    t = np.arange(int(math.floor(t_end / DT_OUT)) + 1) * DT_OUT
    ts = np.where(t < t_up, T0 + ramp * t, np.where(t < t_hold_end, hold, hold - COOL * (t - t_hold_end)))
    return t, ts


def k_true(T):
    """Effective conductivity of the coil wall, rising with temperature."""
    return K_TRUE * (0.6 + 0.6 * T / 700.0)


def conduct(ts, L, k_fun, k_max):
    """Explicit finite differences across the half-wall. Node 0 = centre (symmetry), node M = surface.
    Returns the centre (cold-spot) temperature at every logged sample."""
    dx = L / M
    alpha_max = k_max / RHO_C * 3600                      # m^2/h
    n_sub = max(1, math.ceil(DT_OUT / (0.4 * dx * dx / alpha_max)))
    dt = DT_OUT / n_sub
    c = dt * 3600 / (RHO_C * dx * dx)
    T = np.full(M + 1, ts[0], dtype=float)
    out = [ts[0]]
    for s in range(1, len(ts)):
        for j in range(n_sub):
            sb = ts[s - 1] + (ts[s] - ts[s - 1]) * (j + 1) / n_sub
            T[M] = sb
            kf = k_fun(0.5 * (T[:-1] + T[1:]))           # conductivity on each face between nodes
            N = T.copy()
            N[0] = T[0] + c * 2 * kf[0] * (T[1] - T[0])
            N[1:M] = T[1:M] + c * (kf[1:] * (T[2:] - T[1:M]) - kf[:-1] * (T[1:M] - T[:M - 1]))
            N[M] = sb
            T = N
        out.append(T[0])
    return np.array(out)


def cycle(ramp, hold, thick=1.0, seed=1):
    t, ts = programme(ramp, hold)
    L = L_BASE * thick
    g = rng(seed)
    truth = conduct(ts, L, k_true, K_TRUE * 1.25)
    meas = ts + NOISE * np.array([g() for _ in ts])
    return dict(t=t, ts=ts, L=L, truth=truth, meas=meas, ramp=ramp, hold=hold, thick=thick)


def physics(c, k):
    """The physics soft sensor: same equation, constant assumed k, driven by the MEASURED surface."""
    return conduct(c["meas"], c["L"], lambda T: np.full_like(T, k), k)


# ---------------------------------------------------------------- data-driven pieces
def lag_features(meas, lags):
    idx = np.arange(len(meas))
    return np.stack([meas[np.maximum(0, idx - l)] for l in lags], axis=1)


def knn(train_x, train_y, test_x, k=5):
    """k-nearest neighbours, Euclidean on standardised features, inverse-distance weights."""
    mu, sd = train_x.mean(0), train_x.std(0)
    sd[sd == 0] = 1
    A, Q = (train_x - mu) / sd, (test_x - mu) / sd
    d = np.sqrt(((Q[:, None, :] - A[None, :, :]) ** 2).sum(-1))
    out = np.empty(len(Q))
    for i, row in enumerate(d):
        nn = np.argsort(row, kind="stable")[:k]
        if row[nn[0]] < 1e-9:
            out[i] = train_y[nn[0]]
            continue
        w = 1 / row[nn]
        out[i] = (w * train_y[nn]).sum() / w.sum()
    return out


def hybrid_rows(P, m):
    a, b = P / 100, (m - P) / 100
    return np.stack([np.ones_like(P), a, b, a * b], axis=1)


# ---------------------------------------------------------------- metrics
def metrics(y, yhat, hold, t):
    e = yhat - y
    rmse = float(np.sqrt((e ** 2).mean()))
    r = float(np.corrcoef(y, yhat)[0, 1])
    rrmse = 100 * rmse / y.mean()

    def first(a):
        hit = np.nonzero(a >= hold - BAND)[0]
        return float(t[hit[0]]) if len(hit) else None
    return dict(rmse=rmse, max_dev=float(np.abs(e).max()), r=r, pi=rrmse / (1 + r),
                soak_true=first(y), soak_est=first(yhat))


def soak_word(m):
    if m["soak_est"] is None:
        return "never starts"
    d = m["soak_est"] - m["soak_true"]
    if d < -SOAK_TOL:
        return f"EARLY by {-d:.2f} h"
    if d > SOAK_TOL:
        return f"late by {d:.2f} h"
    return "on time"


# ================================================================= the exercise
if __name__ == "__main__":
    np.set_printoptions(precision=1, suppress=True)
    train = [cycle(seed=11 + i, **c) for i, c in enumerate(TRAIN)]
    Y = np.concatenate([c["truth"] for c in train])
    X0 = np.concatenate([lag_features(c["meas"], [0]) for c in train])
    X1 = np.concatenate([lag_features(c["meas"], LAGS) for c in train])

    print("=" * 72)
    print("Part 1 . The lag you can't see")
    c = cycle(60, 690, seed=101)
    i_end = int(np.argmax(c["ts"] >= 690))
    print(f"End of ramp ({c['t'][i_end]:.2f} h): surface {c['ts'][i_end]:.0f} C, cold spot {c['truth'][i_end]:.0f} C")
    a_ref = K_TRUE / RHO_C * 3600
    print(f"Time scale L^2/alpha with k = {K_TRUE}: {L_BASE**2 / a_ref:.1f} h;"
          f" steady ramp lag ~ ramp * L^2 / (2 alpha) = {60 * L_BASE**2 / (2 * a_ref):.0f} C")
    m = metrics(c["truth"], c["meas"], 690, c["t"])
    print(f"'Cold spot = surface': soak clock would start at {m['soak_est']:.2f} h, truth {m['soak_true']:.2f} h")

    print("=" * 72)
    print("Part 2 . Calibrate the physics (fit one constant k on the 3 training cycles)")
    def mae(k):
        return np.mean(np.concatenate([np.abs(physics(c, k) - c["truth"]) for c in train]))
    lo, hi = 5.0, 60.0
    gr = (math.sqrt(5) - 1) / 2
    a, b = hi - gr * (hi - lo), lo + gr * (hi - lo)
    fa, fb = mae(a), mae(b)
    for _ in range(30):
        if fa < fb:
            hi, b, fb = b, a, fa
            a = hi - gr * (hi - lo)
            fa = mae(a)
        else:
            lo, a, fa = a, b, fb
            b = lo + gr * (hi - lo)
            fb = mae(b)
    k_cal = (a + b) / 2
    print(f"Textbook solid steel k = 45 W/m K -> training MAE {mae(45):.1f} C")
    print(f"Calibrated k = {k_cal:.2f} W/m K   -> training MAE {min(fa, fb):.1f} C")
    k_use = round(k_cal, 1)

    # hybrid: physics(k_use) + linear residual fitted on the training cycles
    Xh = np.concatenate([hybrid_rows(physics(c, k_use), c["meas"]) for c in train])
    Rh = np.concatenate([c["truth"] - physics(c, k_use) for c in train])
    w = np.linalg.lstsq(Xh, Rh, rcond=None)[0]
    print("Hybrid residual coefficients:", np.round(w, 2))

    def all_models(c, k_phys):
        P = physics(c, k_phys)
        est = {
            "surface": c["meas"],
            f"physics k={k_phys}": P,
            "k-NN (now)": knn(X0, Y, lag_features(c["meas"], [0])),
            "k-NN (history)": knn(X1, Y, lag_features(c["meas"], LAGS)),
        }
        if abs(k_phys - k_use) < 1e-9:
            est["hybrid"] = P + hybrid_rows(P, c["meas"]) @ w
        return est

    def table(name, c, k_phys=k_use):
        print(f"-- test cycle: {name} (ramp {c['ramp']} C/h, hold {c['hold']} C, thickness x{c['thick']})")
        print(f"   {'model':18s} {'RMSE':>6s} {'max':>5s} {'r':>7s} {'PI':>6s}  soak clock")
        for k, yhat in all_models(c, k_phys).items():
            m = metrics(c["truth"], yhat, c["hold"], c["t"])
            print(f"   {k:18s} {m['rmse']:6.1f} {m['max_dev']:5.0f} {m['r']:7.4f} {m['pi']:6.2f}  {soak_word(m)}")

    print("=" * 72)
    print("Part 3 . A familiar cycle (like the training data)")
    table("familiar", cycle(60, 690, seed=101), 45.0)
    table("familiar", cycle(60, 690, seed=101))

    print("=" * 72)
    print("Part 4 . Cycles the training data never showed")
    table("hotter hold", cycle(60, 760, seed=101))
    table("heavier coil", cycle(60, 690, 1.3, seed=101))
    table("all three", cycle(110, 760, 1.3, seed=101))
    print(f"   highest cold-spot temperature in the training data: {Y.max():.0f} C")

    print("=" * 72)
    print("Part 5 . How you split the data decides how good the model looks")
    g = np.random.default_rng(0)
    idx = g.permutation(len(Y))
    cut = int(0.75 * len(Y))
    tr_i, te_i = idx[:cut], idx[cut:]
    pred = knn(X1[tr_i], Y[tr_i], X1[te_i])
    print(f"k-NN (history), random 75/25 split of samples:  RMSE {np.sqrt(np.mean((pred - Y[te_i])**2)):.1f} C")
    sizes = np.cumsum([0] + [len(c["truth"]) for c in train])
    errs = []
    for f in range(3):
        te = np.arange(sizes[f], sizes[f + 1])
        tr = np.setdiff1d(np.arange(len(Y)), te)
        p = knn(X1[tr], Y[tr], X1[te])
        errs.append(np.sqrt(np.mean((p - Y[te]) ** 2)))
        print(f"   leave cycle {f + 1} out (ramp {train[f]['ramp']}, hold {train[f]['hold']}): RMSE {errs[-1]:.1f} C")
    print(f"k-NN (history), leave-one-cycle-out mean:       RMSE {np.mean(errs):.1f} C")

    print("=" * 72)
    print("Part 6 . Your turn: see the tasks on the lesson page.")
