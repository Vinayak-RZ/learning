"""
Exercise for the lesson "Conformal prediction under drift" (site/topics/ai/conformal-prediction-under-drift.html).

A soft sensor predicts a lab value y from a plant reading x. The model was right
when it was built; then the plant drifts. We wrap it in four kinds of 90% interval
and watch which ones keep their promise.

Part 1  split vs weighted vs rolling-residual vs ACI intervals, plus a coverage gate.
Part 2  a 1% false-alarm budget for an anomaly score: fixed threshold vs sliding calibration.

Only needs numpy. Run:  python3 conformal-drift-exercise.py
All data is synthetic and made up for teaching.
"""
import numpy as np

ALPHA = 0.10          # we want 90% coverage, so we allow 10% misses
GAMMA = 0.01          # ACI step size (the value Lee & Lee 2026 used)
WINDOW = 300          # recent-residual window for the rolling and ACI intervals
GATE_WINDOW = 200     # the gate looks at the last 200 checked predictions
GATE_FLOOR = 0.85     # below 85% recent coverage, the sensor may not advise
REJECT = 1.5          # part 2: scores above 1.5x the threshold count as "significant" and are kept out
N_CAL, N_TEST, DRIFT_START, DRIFT_END = 500, 5000, 1500, 3500


def model(x):
    """The frozen soft sensor. It is exactly right before the drift."""
    return np.sin(x) + 0.5 * x


def make_plant(rng):
    n = N_CAL + N_TEST
    t = np.arange(n) - N_CAL                       # t < 0 is the calibration month
    ramp = np.clip((t - DRIFT_START) / (DRIFT_END - DRIFT_START), 0, 1)
    x_mean = 1.5 * ramp                            # the plant runs at a new operating point
    bias = 0.30 * ramp                             # the x -> y relationship itself moves
    noise = 0.20 * (1 + ramp)                      # and gets noisier (0.20 -> 0.40)
    x = x_mean + rng.normal(0, 1, n)
    y = model(x) + bias + noise * rng.normal(0, 1, n)
    return x, y


def conformal_quantile(scores, alpha):
    """The ceil((n+1)(1-alpha))-th smallest score; +inf if that rank is past n."""
    n = len(scores)
    k = int(np.ceil((n + 1) * (1 - alpha)))
    if alpha <= 0 or k > n:
        return np.inf
    if alpha >= 1 or k < 1:
        return 0.0
    return np.sort(scores)[k - 1]


def weighted_quantile(scores, weights, w_test, alpha):
    """Tibshirani et al. 2019: weight each calibration score by the likelihood ratio."""
    order = np.argsort(scores)
    s, w = scores[order], weights[order]
    p = np.cumsum(w) / (w.sum() + w_test)          # the test point's mass sits at +inf
    idx = np.searchsorted(p, 1 - alpha)
    return s[idx] if idx < len(s) else np.inf


def gauss_logpdf(x, m, sd):
    return -0.5 * ((x - m) / sd) ** 2 - np.log(sd)


def run_intervals(x, y):
    cal_s = np.abs(y[:N_CAL] - model(x[:N_CAL]))
    xc_m, xc_sd = x[:N_CAL].mean(), x[:N_CAL].std()
    q_split = conformal_quantile(cal_s, ALPHA)

    xt, yt = x[N_CAL:], y[N_CAL:]
    pred = model(xt)
    score = np.abs(yt - pred)
    out = {k: np.zeros((N_TEST, 2)) for k in ["split", "weighted", "rolling", "aci"]}  # (half-width, covered)
    alpha_t = ALPHA
    recent = list(cal_s[-WINDOW:])                 # seed the window with the calibration month

    for t in range(N_TEST):
        # 1. split: one fixed quantile, forever
        q = {"split": q_split}
        # 2. weighted: reweight the old calibration scores towards today's x (covariate shift only)
        lo = max(0, t - 500)
        xs = xt[lo:t] if t - lo >= 50 else x[:N_CAL]
        xm, xsd = xs.mean(), xs.std()
        logw = gauss_logpdf(x[:N_CAL], xm, xsd) - gauss_logpdf(x[:N_CAL], xc_m, xc_sd)
        logw_test = gauss_logpdf(xt[t], xm, xsd) - gauss_logpdf(xt[t], xc_m, xc_sd)
        shift = max(logw.max(), logw_test)
        q["weighted"] = weighted_quantile(cal_s, np.exp(logw - shift), np.exp(logw_test - shift), ALPHA)
        # 3. rolling residual (EnbPI-style): quantile of the most recent residuals, fixed alpha
        win = np.array(recent[-WINDOW:])
        q["rolling"] = conformal_quantile(win, ALPHA)
        # 4. ACI: same window, but alpha_t is nudged after every hit or miss (Gibbs & Candes 2021)
        q["aci"] = conformal_quantile(win, alpha_t)

        for k in out:
            out[k][t] = (q[k], score[t] <= q[k])
        err = 0.0 if score[t] <= q["aci"] else 1.0
        alpha_t = alpha_t + GAMMA * (ALPHA - err)  # missed -> alpha_t drops -> wider next time
        recent.append(score[t])                    # the lab value arrives; its residual joins the window
    return out


def gate(covered):
    """Advice allowed only while recent coverage stays above the floor."""
    blocked = np.zeros(len(covered), bool)
    for t in range(GATE_WINDOW, len(covered)):
        blocked[t] = covered[t - GATE_WINDOW:t].mean() < GATE_FLOOR
    return blocked


def part1(rng):
    x, y = make_plant(rng)
    out = run_intervals(x, y)
    before, after = slice(0, DRIFT_START), slice(DRIFT_END, N_TEST)
    print(f"Part 1: 90% intervals on a drifting soft sensor  (gamma={GAMMA}, window={WINDOW})")
    print(f"{'method':<10}{'cov before':>11}{'cov during':>11}{'cov after':>10}{'cov all':>9}"
          f"{'width before':>13}{'width after':>12}{'gate blocks':>12}")
    for k, v in out.items():
        hw, cov = v[:, 0], v[:, 1].astype(bool)
        finite = np.isfinite(hw)
        w = lambda s: 2 * hw[s][finite[s]].mean()
        print(f"{k:<10}{cov[before].mean():>11.3f}{cov[DRIFT_START:DRIFT_END].mean():>11.3f}"
              f"{cov[after].mean():>10.3f}{cov.mean():>9.3f}{w(before):>13.3f}{w(after):>12.3f}"
              f"{gate(cov).mean():>11.1%}")
        if (~finite).any():
            print(f"{'':<10}({(~finite).sum()} steps with an infinite interval)")
    return out


def part2(rng, eps=0.01, n=20000, cal=1000):
    """An anomaly score whose normal spread slowly grows. Target: 1% false alarms."""
    t = np.arange(n)
    scale = 1 + 1.0 * t / n                        # normal operation gets noisier over time
    score = np.abs(rng.normal(0, 1, n)) * scale
    is_fault = rng.random(n) < 0.02
    score[is_fault] += rng.uniform(3, 6, is_fault.sum()) * scale[is_fault]

    fixed_thr = conformal_quantile(score[:cal][~is_fault[:cal]], eps)
    window, alarms_fixed, alarms_slide = [], np.zeros(n, bool), np.zeros(n, bool)
    window = list(score[:cal][~is_fault[:cal]])
    for i in range(cal, n):
        alarms_fixed[i] = score[i] > fixed_thr
        thr = conformal_quantile(np.array(window[-cal:]), eps)
        alarms_slide[i] = score[i] > thr
        if score[i] <= REJECT * thr:               # rejection: keep only clear outliers out of the window
            window.append(score[i])
    live, normal = slice(cal, n), ~is_fault[cal:]
    print(f"\nPart 2: false-alarm budget {eps:.0%} on a drifting anomaly score")
    for name, a in [("fixed threshold", alarms_fixed), ("sliding calibration", alarms_slide)]:
        a = a[live]
        far_last = a[-5000:][normal[-5000:]].mean()
        print(f"{name:<20} false-alarm rate {a[normal].mean():.3%} (last quarter {far_last:.3%}),"
              f" faults caught {a[~normal].mean():.1%}")


if __name__ == "__main__":
    part1(np.random.default_rng(7))
    part2(np.random.default_rng(11))
