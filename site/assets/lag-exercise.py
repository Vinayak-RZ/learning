"""Variable lag across forge -> heat treat -> lab.

FIFO queues keep batch order. Delay between forge exit and lab arrival
varies (queues, furnace loading, shift breaks). Quality of a batch depends
on that batch's forge and soak temperatures. We join lab hardness to
upstream features three ways:

  1. Oracle: exact batch ID (what a track-and-trace system would give).
  2. Fixed window: assume a constant lag L (plant folklore or a median).
  3. Cross-correlation: scan L and pick the lag that maximises
     |corr(forge_temp_linked, hardness)|, then join with that L.

Needs only numpy. Run: python3 lag-exercise.py
"""
from __future__ import annotations

import numpy as np

SEED_MAIN = 1
SEED_WIDE = 3
N = 600


def nearest(t_src: np.ndarray, feat: np.ndarray, t_query: np.ndarray):
    """For each query time, index of the nearest source time."""
    out = np.empty(len(t_query), dtype=int)
    for i, tq in enumerate(t_query):
        j = int(np.clip(np.searchsorted(t_src, tq), 0, len(t_src) - 1))
        cands = [j]
        if j > 0:
            cands.append(j - 1)
        if j + 1 < len(t_src):
            cands.append(j + 1)
        out[i] = min(cands, key=lambda k: abs(t_src[k] - tq))
    return out, feat[out]


def fit_r2_rmse(X, y):
    Xa = np.c_[np.asarray(X, float), np.ones(len(y))]
    coef, *_ = np.linalg.lstsq(Xa, y, rcond=None)
    pred = Xa @ coef
    ss_res = float(((y - pred) ** 2).sum())
    ss_tot = float(((y - y.mean()) ** 2).sum())
    r2 = 1.0 - ss_res / ss_tot if ss_tot > 0 else 0.0
    rmse = float(np.sqrt(np.mean((y - pred) ** 2)))
    return r2, rmse, coef


def simulate(seed: int, lag_mean: float, lag_std: float, n: int = N):
    rng = np.random.default_rng(seed)
    T_forge = 1100.0 + 45.0 * rng.normal(0, 1, n)
    T_soak = 900.0 + 25.0 * rng.normal(0, 1, n)
    hardness = (
        0.09 * (T_forge - 1100.0)
        + 0.035 * (T_soak - 900.0)
        + rng.normal(0, 1.2, n)
    )
    raw = np.clip(rng.normal(lag_mean, lag_std, n), 1.0, None)
    t_forge = np.arange(n, dtype=float)
    t_lab = np.empty(n)
    t_lab[0] = t_forge[0] + raw[0]
    for i in range(1, n):
        # FIFO: lab arrivals cannot overtake
        t_lab[i] = max(t_forge[i] + raw[i], t_lab[i - 1] + 0.5)
    lag = t_lab - t_forge
    t_ht = t_forge + 0.55 * lag
    return {
        "T_forge": T_forge,
        "T_soak": T_soak,
        "hardness": hardness,
        "t_forge": t_forge,
        "t_ht": t_ht,
        "t_lab": t_lab,
        "lag": lag,
    }


def evaluate(sim, assumed_lag: float, scan_hi: int | None = None):
    T_forge = sim["T_forge"]
    T_soak = sim["T_soak"]
    H = sim["hardness"]
    t_forge = sim["t_forge"]
    t_ht = sim["t_ht"]
    t_lab = sim["t_lab"]
    n = len(H)
    true_batch = np.arange(n)

    r_or, rm_or, _ = fit_r2_rmse(np.c_[T_forge, T_soak], H)

    idx_f, Tf_f = nearest(t_forge, T_forge, t_lab - assumed_lag)
    _, Ts_f = nearest(t_ht, T_soak, t_lab - assumed_lag * 0.45)
    r_fx, rm_fx, _ = fit_r2_rmse(np.c_[Tf_f, Ts_f], H)
    wrong_fx = float((true_batch != idx_f).mean())

    hi = scan_hi if scan_hi is not None else int(sim["lag"].mean() + 4 * sim["lag"].std()) + 8
    best_L, best_c = 0, -1.0
    for L in range(0, max(hi, 1)):
        _, Tf_try = nearest(t_forge, T_forge, t_lab - L)
        c = abs(float(np.corrcoef(Tf_try, H)[0, 1]))
        if c > best_c:
            best_c, best_L = c, L
    idx_xc, Tf_xc = nearest(t_forge, T_forge, t_lab - best_L)
    _, Ts_xc = nearest(t_ht, T_soak, t_lab - best_L * 0.45)
    r_xc, rm_xc, _ = fit_r2_rmse(np.c_[Tf_xc, Ts_xc], H)
    wrong_xc = float((true_batch != idx_xc).mean())

    return {
        "lag_mean": float(sim["lag"].mean()),
        "lag_std": float(sim["lag"].std()),
        "lag_med": float(np.median(sim["lag"])),
        "assumed": assumed_lag,
        "r_or": r_or,
        "rm_or": rm_or,
        "r_fx": r_fx,
        "rm_fx": rm_fx,
        "wrong_fx": wrong_fx,
        "best_L": best_L,
        "best_c": best_c,
        "r_xc": r_xc,
        "rm_xc": rm_xc,
        "wrong_xc": wrong_xc,
        # toy wrong-batch peek for the worked example
        "peek": [
            {
                "i": int(i),
                "t_lab": float(t_lab[i]),
                "true": int(true_batch[i]),
                "fixed": int(idx_f[i]),
                "xcorr": int(idx_xc[i]),
                "Tf_true": float(T_forge[true_batch[i]]),
                "Tf_fixed": float(T_forge[idx_f[i]]),
                "H": float(H[i]),
            }
            for i in range(5)
        ],
    }


def fmt(r):
    print(
        f"  lag mean={r['lag_mean']:.2f}  std={r['lag_std']:.2f}  "
        f"median={r['lag_med']:.1f}  assumed folklore L={r['assumed']:.0f}"
    )
    print(
        f"  oracle (batch ID):     R²={r['r_or']:.3f}  RMSE={r['rm_or']:.3f}"
    )
    print(
        f"  fixed window L={r['assumed']:.0f}:   R²={r['r_fx']:.3f}  RMSE={r['rm_fx']:.3f}  "
        f"wrong links={100 * r['wrong_fx']:.1f}%"
    )
    print(
        f"  xcorr best L={r['best_L']}:    R²={r['r_xc']:.3f}  RMSE={r['rm_xc']:.3f}  "
        f"wrong links={100 * r['wrong_xc']:.1f}%  |corr|={r['best_c']:.3f}"
    )


def main():
    print("=== Part 1 · Nearly fixed queues, wrong folklore lag ===")
    print("Forge exits every 1 time unit. True lag ~ N(15, 0.4), FIFO.")
    print("Plant folklore assumed lag = 5 (a shift habit that never got updated).")
    sim1 = simulate(SEED_MAIN, lag_mean=15.0, lag_std=0.4)
    r1 = evaluate(sim1, assumed_lag=5.0)
    fmt(r1)
    print("  First five lab arrivals (batch index linked):")
    for p in r1["peek"]:
        print(
            f"    lab@t={p['t_lab']:.1f}  true={p['true']}  "
            f"fixed→{p['fixed']}  xcorr→{p['xcorr']}  "
            f"H={p['H']:.2f}  Tf_true={p['Tf_true']:.1f}  Tf_fixed={p['Tf_fixed']:.1f}"
        )

    print()
    print("=== Part 2 · Wide queue swing, same wrong folklore ===")
    print("True lag ~ N(15, 5.0) with FIFO. Constant lag (even the best one) struggles.")
    sim2 = simulate(SEED_WIDE, lag_mean=15.0, lag_std=5.0)
    r2 = evaluate(sim2, assumed_lag=5.0)
    fmt(r2)

    print()
    print("=== Part 3 · Confidence proxy ===")
    print(
        "Link confidence ≈ |cross-correlation| at the chosen lag, "
        "plus agreement of nearby lags."
    )
    print(
        f"  Part 1 best |corr|={r1['best_c']:.3f} (usable constant lag).  "
        f"Part 2 best |corr|={r2['best_c']:.3f} (weak: prefer IDs or variable lag)."
    )
    # Peak sharpness: corr at best vs ±2
    for label, sim, r in (("Part1", sim1, r1), ("Part2", sim2, r2)):
        scores = []
        for L in range(max(0, r["best_L"] - 2), r["best_L"] + 3):
            _, Tf = nearest(sim["t_forge"], sim["T_forge"], sim["t_lab"] - L)
            scores.append(abs(float(np.corrcoef(Tf, sim["hardness"])[0, 1])))
        peak = scores[2] if len(scores) == 5 else max(scores)
        side = (sum(scores) - peak) / max(len(scores) - 1, 1)
        print(
            f"  {label} peak sharpness: best={peak:.3f}  "
            f"mean of ±2 neighbours={side:.3f}  "
            f"ratio={peak / max(side, 1e-9):.2f}"
        )


if __name__ == "__main__":
    main()
