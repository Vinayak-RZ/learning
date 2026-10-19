"""
Exercise for the lesson "Causal inference for plant data: what happens if I turn the knob?"
(site/topics/ai/causal-inference-for-plants.html, downloadable from that page).

ALL DATA IS SYNTHETIC: a made-up water-cooled section. Operators open the cooling valve (%) more on
hot days, at high load and when the supply water is warm; all three also heat the product.
The true effect of the valve on exit temperature is -0.30 degC per % of valve opening.

Part 1  Naive slope vs regression adjustment with different control sets (incl. a mediator).
Part 2  A hidden confounder, and a randomised step test that does not care.
Part 3  Curved confounding: linear adjustment vs double ML with cross-fitting.
Part 4  Before/after vs difference-in-differences on two lines, and broken parallel trends.
Part 5  Granger "causality" between two tags that never touch each other.
Part 6  Closed loop: a controller makes the valve-temperature relation lie.

Only needs numpy. Run:  python3 causal-exercise.py
"""
import numpy as np

TRUE_BETA, TRUE_TAU = -0.30, -2.0


def make(rng, days=180, c=1.0, noise=1.0, nonlinear=False, step=False):
    t = np.arange(days)
    ambient = 25 + 7 * np.sin(2 * np.pi * t / max(days, 120)) + 2 * rng.normal(size=days)
    load = 10 + 1.5 * rng.normal(size=days)
    water = 22 + 0.3 * (ambient - 25) + 1.5 * rng.normal(size=days)
    da = ambient - 25
    valve = 40 + c * (0.8 * da + 2 * (load - 10) + 2 * (water - 22)) + 4 * rng.normal(size=days)
    if nonlinear:
        valve += c * 0.12 * da ** 2
    offset = np.where(rng.random(days) < 0.5, -5.0, 5.0) if step else np.zeros(days)
    valve = np.clip(valve + offset, 0, 100)
    heat = 5 * valve + 10 * rng.normal(size=days)            # kW removed: the path the valve acts through
    exit_t = 60 + da + 1.5 * (load - 10) + 1.2 * (water - 22) + (TRUE_BETA / 5) * heat + noise * rng.normal(size=days)
    if nonlinear:
        exit_t += 0.15 * da ** 2
    return dict(ambient=ambient, load=load, water=water, valve=valve, heat=heat, exit=exit_t, offset=offset)


def residualise(y, F):
    """y minus its least-squares fit on [1, F]."""
    X = np.column_stack([np.ones(len(y))] + list(F))
    w, *_ = np.linalg.lstsq(X, y, rcond=None)
    return y - X @ w


def adjusted_slope(d, controls):
    F = [d[c] for c in controls]
    rx, ry = residualise(d["valve"], F), residualise(d["exit"], F)
    b = rx @ ry / (rx @ rx)
    se = np.sqrt(((ry - b * rx) ** 2).sum() / (len(rx) - len(controls) - 2) / (rx @ rx))
    return b, se


def flex(d, controls, idx, mu, sd):
    z = [(d[c][idx] - mu[c]) / sd[c] for c in controls]
    cols = [v ** p for v in z for p in (1, 2, 3)]
    cols += [z[i] * z[j] for i in range(len(z)) for j in range(i + 1, len(z))]
    return np.column_stack([np.ones(len(idx))] + cols)


def dml(d, controls, folds=5):
    """Partially linear double ML: cross-fitted flexible E[X|W] and E[Y|W], then residual-on-residual."""
    n = len(d["valve"]); mu = {c: d[c].mean() for c in controls}; sd = {c: d[c].std() for c in controls}
    rx, ry = np.empty(n), np.empty(n)
    for k in range(folds):
        te = np.arange(n) % folds == k; tr = ~te
        Ftr, Fte = flex(d, controls, np.where(tr)[0], mu, sd), flex(d, controls, np.where(te)[0], mu, sd)
        for target, out in (("valve", rx), ("exit", ry)):
            w = np.linalg.solve(Ftr.T @ Ftr + 1e-3 * np.eye(Ftr.shape[1]), Ftr.T @ d[target][tr])
            out[te] = d[target][te] - Fte @ w
    b = rx @ ry / (rx @ rx)
    se = np.sqrt(((ry - b * rx) ** 2).mean() / (rx @ rx))
    return b, se


def show(name, b, se, truth=TRUE_BETA):
    print(f"  {name:<34} {b:+.3f}  (95% CI {b - 1.96 * se:+.3f} to {b + 1.96 * se:+.3f})   truth {truth:+.2f}")


def part1(rng):
    print("Part 1  Which controls?  (180 days, operators react to conditions)")
    d = make(rng)
    for name, ctl in [("naive (no controls)", []), ("ambient", ["ambient"]), ("ambient + load", ["ambient", "load"]),
                      ("ambient + load + water", ["ambient", "load", "water"]),
                      ("... + heat removed (mediator)", ["ambient", "load", "water", "heat"])]:
        show(name, *adjusted_slope(d, ctl))


def part2(rng):
    print("\nPart 2  Water temperature not logged (hidden confounder), then a step test")
    biased, steps = [], []
    for _ in range(200):
        d = make(rng); biased.append(adjusted_slope(d, ["ambient", "load"])[0])
        s = make(rng, step=True); up = s["offset"] > 0
        steps.append((s["exit"][up].mean() - s["exit"][~up].mean()) / (s["valve"][up].mean() - s["valve"][~up].mean()))
    print(f"  adjust ambient + load, 200 datasets: mean {np.mean(biased):+.3f}, spread (sd) {np.std(biased):.3f}")
    print(f"  random +/-5% daily step test:        mean {np.mean(steps):+.3f}, spread (sd) {np.std(steps):.3f}")
    s = make(rng, step=True)
    show("step data, regress on whole valve", *adjusted_slope(s, ["ambient", "load"]))
    F = [s["ambient"], s["load"]]                       # analyse by the coin: reduced form / first stage
    ro, ry, rv = residualise(s["offset"], F), residualise(s["exit"], F), residualise(s["valve"], F)
    b = (ro @ ry) / (ro @ rv)
    se = np.sqrt(((ry - b * rv) ** 2).sum() / (len(ro) - 4) * (ro @ ro)) / abs(ro @ rv)
    show("step data, by the coin (IV)", b, se)


def part3(rng):
    print("\nPart 3  Curved ambient effect (operators open much more on very hot days)")
    lin, dm = [], []
    for _ in range(100):
        d = make(rng, nonlinear=True)
        lin.append(adjusted_slope(d, ["ambient", "load", "water"])[0]); dm.append(dml(d, ["ambient", "load", "water"])[0])
    print(f"  linear adjustment, 100 datasets: mean {np.mean(lin):+.3f}")
    print(f"  double ML (cubic, 5-fold):       mean {np.mean(dm):+.3f}")


def part4(rng, days=180, c=1.0):
    print("\nPart 4  A change on line 1 at day 90; summer arrives during the window")
    for parallel in (True, False):
        t = np.arange(days); amb = 20 + 10 * c * t / days + 2 * rng.normal(size=days); after = t >= days // 2
        l1 = 60 + (amb - 25) + TRUE_TAU * after + rng.normal(size=days)
        l2 = 58 + (1.0 if parallel else 0.4) * (amb - 25) + rng.normal(size=days)
        ba = l1[after].mean() - l1[~after].mean()
        dd = ba - (l2[after].mean() - l2[~after].mean())
        print(f"  parallel trends {str(parallel):<5}: before/after {ba:+.2f}   diff-in-diff {dd:+.2f}   truth {TRUE_TAU:+.1f}")


def granger_gain(x, y, lags=3):
    """Fraction of y's one-step prediction error removed by adding x's past to y's own past."""
    n = len(y); Y = y[lags:]
    own = np.column_stack([np.ones(n - lags)] + [y[lags - k:n - k] for k in range(1, lags + 1)])
    both = np.column_stack([own] + [x[lags - k:n - k] for k in range(1, lags + 1)])
    e1 = Y - own @ np.linalg.lstsq(own, Y, rcond=None)[0]; e2 = Y - both @ np.linalg.lstsq(both, Y, rcond=None)[0]
    return 1 - (e2 @ e2) / (e1 @ e1)


def part5(rng, n=2000):
    print("\nPart 5  Granger test on two tags that share a driver but never touch")
    z = np.zeros(n)
    for t in range(1, n):
        z[t] = 0.9 * z[t - 1] + rng.normal()                # ambient-like common driver
    a = np.roll(z, 1) + 0.3 * rng.normal(size=n)              # tag A feels it after 1 step
    b = np.roll(z, 4) + 0.3 * rng.normal(size=n)              # tag B feels it after 4 steps
    print(f"  past A explains {100 * granger_gain(a, b):.0f}% of B's leftover prediction error  -> 'A Granger-causes B'")
    print(f"  past B explains {100 * granger_gain(b, a):.0f}% of A's leftover prediction error")


def part6(rng, n=3000):
    print("\nPart 6  Closed loop: a PI controller moves the valve to hold 60 degC")
    T, integ, valves, temps = 60.0, 0.0, [], []
    for _ in range(n):
        dist = rng.normal() * 2                                # heat disturbances the controller fights
        err = T - 60.0; integ += err
        v = np.clip(40 + 4 * err + 0.5 * integ, 0, 100)
        T = 0.7 * T + 0.3 * (60 + 12 + TRUE_BETA * v + dist) # plant: valve really cools
        valves.append(v); temps.append(T)
    v, T = np.array(valves[200:]), np.array(temps[200:])
    b = np.cov(v, T)[0, 1] / v.var()
    print(f"  slope of temperature on valve from loop data: {b:+.3f}   truth {TRUE_BETA:+.2f}")


if __name__ == "__main__":
    rng = np.random.default_rng(7)
    part1(rng); part2(rng); part3(rng); part4(rng); part5(rng); part6(rng)
