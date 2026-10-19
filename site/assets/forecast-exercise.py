"""Forecasting a plant signal honestly (numpy only).

Made-up hourly steam demand of a heat-treatment shop, 8 weeks: daily cycle, quieter
weekends, a production plan known in advance, autocorrelated noise, optional regime
shift. Five forecasters (naive, seasonal naive, Holt-Winters, ridge on lags,
gradient-boosted stumps on lags), a rolling-origin backtest, a leaky feature, and
split-conformal 90% intervals checked on two "live" weeks.

Run:  python3 forecast-exercise.py
"""
import numpy as np

H, WEEK = 24, 168
N, TRAIN_END, LIVE_START, SHIFT_AT = 8 * WEEK, 2 * WEEK, 6 * WEEK, 6 * WEEK + 48


def make_data(sched_effect=1.0, shift=0.0, seed=7):
    rng = np.random.default_rng(seed)
    sched = np.zeros(N)
    t, run = 0, 0
    while t < N:
        run = 1.0 if rng.random() < 0.55 else 0.0
        length = 4 + rng.integers(0, 9)
        sched[t:t + length] = run
        t += length
    hr, day = np.arange(N) % H, (np.arange(N) // H) % 7
    s = shift * (np.arange(N) >= SHIFT_AT)
    e, noise = 0.0, np.zeros(N)
    for i in range(N):
        e = 0.7 * e + 1.5 * (1 + 0.5 * s[i]) * rng.standard_normal()
        noise[i] = e
    y = 40 + 6 * np.sin(2 * np.pi * (hr - 8) / H) - 5 * (day >= 5) + 6 * s \
        + sched_effect * 12 * (1 + 0.3 * s) * sched + noise
    return y, sched


def cma(y, t):
    """Centred 7-hour mean at t: needs y[t-3 .. t+3]. The leaky feature."""
    return y[max(0, t - 3):t + 4].mean()


def features(y, sched, t, h, leak=False, live=False):
    o, k, hr, day = t - h, int(np.ceil(h / H)) * H, t % H, (t // H) % 7
    f = [1.0, y[o], y[o - 1], y[t - k], y[t - WEEK], sched[t], sched[t - 1],
         np.sin(2 * np.pi * hr / H), np.cos(2 * np.pi * hr / H), float(day >= 5)]
    if leak:  # the backtest pipeline smooths the stored history; live can only smooth up to the origin
        f.append(cma(y, o - 3) if live else cma(y, t))
    return np.array(f)


def ridge_fit(X, Y, lam=1.0):
    P = np.eye(X.shape[1]) * lam
    P[0, 0] = 0
    return np.linalg.solve(X.T @ X + P, X.T @ Y)


def gbm_fit(X, Y, rounds=300, lr=0.1):
    """Gradient boosting with depth-1 trees (stumps) on squared error."""
    f0, r, stumps = Y.mean(), Y - Y.mean(), []
    cand = [np.unique(np.quantile(X[:, j], np.linspace(0.05, 0.95, 19))) for j in range(X.shape[1])]
    for _ in range(rounds):
        best = (np.inf, None)
        for j in range(1, X.shape[1]):
            for c in cand[j]:
                m = X[:, j] <= c
                if m.all() or (~m).all():
                    continue
                a, b = r[m].mean(), r[~m].mean()
                sse = ((r[m] - a) ** 2).sum() + ((r[~m] - b) ** 2).sum()
                if sse < best[0]:
                    best = (sse, (j, c, a, b))
        j, c, a, b = best[1]
        stumps.append((j, c, lr * a, lr * b))
        r = r - np.where(X[:, j] <= c, lr * a, lr * b)
    return f0, stumps


def gbm_predict(model, x):
    f0, stumps = model
    return f0 + sum(a if x[j] <= c else b for j, c, a, b in stumps)


def holt_winters(y, alpha=0.25, beta=0.005, gamma=0.2):
    n = len(y)
    L, B, S = np.zeros(n), np.zeros(n), np.zeros(n)
    l, b = y[:H].mean(), (y[H:2 * H].mean() - y[:H].mean()) / H
    S[:H], L[:H], B[:H] = y[:H] - l, l, b
    for t in range(H, n):
        L[t] = alpha * (y[t] - S[t - H]) + (1 - alpha) * (L[t - 1] + B[t - 1])
        B[t] = beta * (L[t] - L[t - 1]) + (1 - beta) * B[t - 1]
        S[t] = gamma * (y[t] - L[t]) + (1 - gamma) * S[t - H]
    return lambda o, h: L[o] + h * B[o] + S[o - H + 1 + ((h - 1) % H)]


def conformal_q(abs_err, level=0.9):
    s = np.sort(abs_err)
    k = min(len(s) - 1, int(np.ceil((len(s) + 1) * level)) - 1)
    return s[k]


def evaluate(h=24, sched_effect=1.0, shift=0.0, leak=False, methods=("naive", "snaive", "ets", "ridge", "gbm")):
    y, sched = make_data(sched_effect, shift)
    start = max(TRAIN_END, WEEK + h + 2)
    hw = holt_winters(y)
    scale = np.abs(y[WEEK:TRAIN_END] - y[:TRAIN_END - WEEK]).mean()
    preds = {m: np.full(N, np.nan) for m in methods}
    ridge_w, gbm_m = None, None
    for t in range(start, N):
        o = t - h
        if "naive" in preds:
            preds["naive"][t] = y[o]
        if "snaive" in preds:
            preds["snaive"][t] = y[t - int(np.ceil(h / WEEK)) * WEEK]
        if "ets" in preds:
            preds["ets"][t] = hw(o, h)
        refit_day, refit_week = (t - start) % H == 0, (t - start) % WEEK == 0
        if ("ridge" in preds and refit_day) or ("gbm" in preds and refit_week):
            rows = range(WEEK + h + 2, o + 1)
            X = np.array([features(y, sched, s, h, leak) for s in rows])
            Y = y[list(rows)]
            if "ridge" in preds and refit_day:
                ridge_w = ridge_fit(X, Y)
            if "gbm" in preds and refit_week:
                gbm_m = gbm_fit(X, Y)
        x = features(y, sched, t, h, leak, live=t >= LIVE_START)
        if "ridge" in preds:
            preds["ridge"][t] = x @ ridge_w
        if "gbm" in preds:
            preds["gbm"][t] = gbm_predict(gbm_m, x)
    res = {}
    for m, p in preds.items():
        bt, lv = (y - p)[start:LIVE_START], (y - p)[LIVE_START:]
        q = conformal_q(np.abs(bt))
        res[m] = (np.abs(bt).mean(), np.abs(lv).mean(), np.abs(lv).mean() / scale, (np.abs(lv) <= q).mean())
    return res


if __name__ == "__main__":
    cases = [
        ("1 no plan, h=24", dict(h=24, sched_effect=0.0)),
        ("2 plan known, h=24", dict(h=24)),
        ("3 leaky feature", dict(h=24, leak=True)),
        ("4 regime shift 1.5", dict(h=24, shift=1.5)),
        ("5 next hour, h=1", dict(h=1)),
    ]
    print(f"{'case':22s} {'method':7s} {'MAE back':>8s} {'MAE live':>8s} {'MASE':>5s} {'90% cov':>7s}")
    for name, kw in cases:
        for m, (b, l, mase, cov) in evaluate(**kw).items():
            print(f"{name:22s} {m:7s} {b:8.2f} {l:8.2f} {mase:5.2f} {cov:7.1%}")
    print("\nHand example (simple exponential smoothing, alpha = 0.5):")
    ys, lvl, errs = [10, 12, 11, 15], 10.0, []
    for v in ys[1:]:
        errs.append(abs(v - lvl))
        lvl = 0.5 * v + 0.5 * lvl
    naive = [abs(ys[i] - ys[i - 1]) for i in range(1, 4)]
    print(f"  next forecast {lvl:.1f}, MAE {np.mean(errs):.2f}, naive MAE {np.mean(naive):.2f}, MASE {np.mean(errs) / np.mean(naive):.3f}")
