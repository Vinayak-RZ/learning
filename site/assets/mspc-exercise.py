"""
Exercise for the lesson "Multivariate SPC: watching the shape, not just the numbers"
(site/topics/manufacturing/multivariate-spc.html, downloadable from that page).

ALL DATA IS SYNTHETIC: a made-up carburising furnace, six tags driven by two hidden causes.

Part 1  Two correlated tags: a univariate "box" vs the Hotelling T^2 ellipse.
Part 2  Phase I vs Phase II T^2 limits from the beta and F distributions (computed here, no scipy).
Part 3  PCA monitoring of six tags: T^2 and SPE (Q) with the Jackson-Mudholkar limit,
        for four fault types and for 1-4 kept components.
Part 4  Contribution plots: which tag does each alarm point at?
Part 5  MEWMA: small persistent shifts that a plain T^2 chart is slow to see.

Only needs numpy. Run:  python3 mspc-exercise.py
"""
import math
import numpy as np

ALPHA = 0.01


# ---------- distributions without scipy ----------
def _betacf(a, b, x):
    qab, qap, qam = a + b, a + 1, a - 1
    c, d = 1.0, 1 - qab * x / qap
    d = 1 / (d if abs(d) > 1e-30 else 1e-30)
    h = d
    for m in range(1, 300):
        m2 = 2 * m
        for aa in (m * (b - m) * x / ((qam + m2) * (a + m2)), -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))):
            d = 1 + aa * d; d = 1 / (d if abs(d) > 1e-30 else 1e-30)
            c = 1 + aa / c; c = c if abs(c) > 1e-30 else 1e-30
            h *= d * c
        if abs(d * c - 1) < 3e-12:
            break
    return h


def ibeta(x, a, b):
    """Regularised incomplete beta function I_x(a, b)."""
    if x <= 0: return 0.0
    if x >= 1: return 1.0
    bt = math.exp(math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log(1 - x))
    return bt * _betacf(a, b, x) / a if x < (a + 1) / (a + b + 2) else 1 - bt * _betacf(b, a, 1 - x) / b


def invert(cdf, p, lo, hi):
    for _ in range(200):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if cdf(mid) < p else (lo, mid)
    return (lo + hi) / 2


f_quantile = lambda p, d1, d2: invert(lambda f: ibeta(d1 * f / (d1 * f + d2), d1 / 2, d2 / 2), p, 0, 1e4)
beta_quantile = lambda p, a, b: invert(lambda x: ibeta(x, a, b), p, 0, 1)
norm_quantile = lambda p: invert(lambda z: 0.5 * (1 + math.erf(z / math.sqrt(2))), p, -10, 10)


def t2_limit_phase2(p, m, alpha=ALPHA):
    """New individual observations, parameters estimated from m Phase I points (Montgomery)."""
    return p * (m + 1) * (m - 1) / (m * m - m * p) * f_quantile(1 - alpha, p, m - p)


def t2_limit_phase1(p, m, alpha=ALPHA):
    """Phase I points judged against an estimate that includes themselves: beta distribution."""
    return (m - 1) ** 2 / m * beta_quantile(1 - alpha, p / 2, (m - p - 1) / 2)


def q_limit(discarded, alpha=ALPHA):
    """Jackson & Mudholkar (1979) upper limit for Q = SPE, from the eigenvalues you did NOT keep."""
    t1, t2, t3 = (np.sum(np.asarray(discarded) ** i) for i in (1, 2, 3))
    h0 = 1 - 2 * t1 * t3 / (3 * t2 ** 2)
    c = norm_quantile(1 - alpha)
    return t1 * (c * math.sqrt(2 * t2 * h0 ** 2) / t1 + 1 + t2 * h0 * (h0 - 1) / t1 ** 2) ** (1 / h0)


# ---------- Part 1 + 2 ----------
def part12(rng, rho=0.9, m=50):
    print(f"Part 1: two tags with correlation {rho}, Phase I m = {m}, alpha = {ALPHA}")
    C = np.array([[1, rho], [rho, 1]])
    p1 = rng.multivariate_normal([0, 0], C, m)
    mu, S = p1.mean(0), np.cov(p1.T)
    Si, sd = np.linalg.inv(S), np.sqrt(np.diag(S))
    ucl = t2_limit_phase2(2, m)
    box = norm_quantile(1 - ALPHA / 4)       # each tag at alpha/2 per side, two tags -> same overall rate
    faults = {"normal": (0, 0), "both up 3 sigma (along the correlation)": (3, 3),
              "probe up 1.5, CO2 down 1.5 (correlation break)": (1.5, -1.5), "one tag up 3 sigma": (3, 0)}
    for name, shift in faults.items():
        X = rng.multivariate_normal([0, 0], C, 2000) + shift
        d = X - mu
        t2 = np.einsum("ij,jk,ik->i", d, Si, d)
        in_box = (np.abs(d / sd) > box).any(1).mean()
        print(f"  {name:<48} box flags {in_box:6.1%}   ellipse (T^2 > {ucl:.2f}) flags {(t2 > ucl).mean():6.1%}")
    print(f"\nPart 2: limits for p = 2 with m = {m}:  Phase I (beta) {t2_limit_phase1(2, m):.3f}"
          f"   Phase II (F) {ucl:.3f}   large-m chi-square {-2 * math.log(ALPHA):.3f}")


# ---------- six-tag furnace ----------
TAGS = ["temp", "heater", "cp_probe", "gas_flow", "co2_ir", "dew_point"]
LOAD = np.array([[0.9, 0.0], [0.85, 0.15], [0.1, 0.9], [0.2, 0.85], [0.0, -0.9], [0.0, -0.8]])
NOISE = 0.3


def furnace(rng, n, fault="none", size=1.0, start=0):
    F = rng.normal(size=(n, 2))
    X = F @ LOAD.T + NOISE * rng.normal(size=(n, 6))
    on = np.arange(n) >= start
    if fault == "load":  X[on] += 3 * size * LOAD[:, 1]
    if fault == "bias":  X[on, 2] -= 1.2 * size
    if fault == "break": X[on, 2] = 0.9 * rng.normal(size=on.sum()) + NOISE * rng.normal(size=on.sum())
    if fault == "drift": X[on, 3] += 1.5 * size * np.minimum(1, (np.arange(on.sum()) + 1) / 40)
    return X


class PCAMonitor:
    def __init__(self, X, k):
        self.mu, self.sd = X.mean(0), X.std(0, ddof=1)
        Z = (X - self.mu) / self.sd
        lam, V = np.linalg.eigh(np.cov(Z.T))
        order = np.argsort(lam)[::-1]
        self.lam_all, V = lam[order], V[:, order]
        self.P, self.lam, self.k = V[:, :k], self.lam_all[:k], k
        self.t2_lim = t2_limit_phase2(k, len(X))
        self.q_lim = q_limit(self.lam_all[k:])

    def score(self, X):
        Z = (X - self.mu) / self.sd
        T = Z @ self.P
        E = Z - T @ self.P.T
        t2 = (T ** 2 / self.lam).sum(1)
        c_t2 = Z * ((T / self.lam) @ self.P.T)        # sums across tags to T^2
        return t2, (E ** 2).sum(1), c_t2, E ** 2


def part34(rng, m=200, n=120, start=60):
    train = furnace(rng, m)
    lam = PCAMonitor(train, 2).lam_all
    print("\nPart 3: PCA on six tags. Eigenvalues:", " ".join(f"{v:.2f}" for v in lam),
          f"  (first two explain {lam[:2].sum() / lam.sum():.1%})")
    print(f"  {'fault':<7}{'k':>3}{'T2 lim':>8}{'Q lim':>7}{'T2 alarms':>11}{'SPE alarms':>12}{'first alarm':>13}")
    tests = {f: furnace(rng, n, f, 1.0, start) for f in ("none", "load", "bias", "break", "drift")}
    for f, X in tests.items():
        for k in (1, 2, 3, 4):
            mon = PCAMonitor(train, k)
            t2, q, *_ = mon.score(X)
            alarm = (t2 > mon.t2_lim) | (q > mon.q_lim)
            first = np.flatnonzero(alarm[start:])
            print(f"  {f:<7}{k:>3}{mon.t2_lim:>8.2f}{mon.q_lim:>7.2f}{(t2[start:] > mon.t2_lim).mean():>11.0%}"
                  f"{(q[start:] > mon.q_lim).mean():>12.0%}{('+' + str(first[0])) if len(first) else 'never':>13}")
    print("\nPart 4: contributions at the first alarm (k = 2). Biggest share first.")
    mon = PCAMonitor(train, 2)
    for f in ("load", "bias", "break", "drift"):
        t2, q, ct2, cq = mon.score(tests[f])
        alarm = np.flatnonzero(((t2 > mon.t2_lim) | (q > mon.q_lim))[start:])
        if not len(alarm):
            print(f"  {f:<6} no alarm"); continue
        i = start + alarm[0]
        stat, c = ("SPE", cq[i]) if q[i] > mon.q_lim else ("T2", ct2[i])
        top = np.argsort(-np.abs(c))[:3]
        share = np.abs(c) / np.abs(c).sum()
        print(f"  {f:<6} {stat:<3} alarm at +{alarm[0]}: " + ", ".join(f"{TAGS[j]} {share[j]:.0%}" for j in top))


def part5(rng, lam=0.1, runs=300):
    """Both charts tuned to the same in-control ARL of about 200, then a small shift along the correlation."""
    print(f"\nPart 5: MEWMA (lambda = {lam}) vs plain T^2 on two tags (rho 0.9), both with in-control ARL about 200")
    C = np.array([[1, 0.9], [0.9, 1]])
    Si = np.linalg.inv(C)
    t2_lim = -2 * math.log(0.005)          # known parameters: chi-square, 2 dof, alpha 0.005 -> ARL0 = 200
    h = 8.66                               # MEWMA limit for p = 2, lambda = 0.1, ARL0 about 200 (Lowry et al. 1992)
    for shift in ([0, 0], [0.5, 0.5], [1, 1]):
        rl_t2, rl_me = [], []
        for _ in range(runs):
            X = rng.multivariate_normal([0, 0], C, 3000) + shift
            t2 = np.einsum("ij,jk,ik->i", X, Si, X)
            z, hit = np.zeros(2), 3000
            for i, x in enumerate(X, 1):
                z = lam * x + (1 - lam) * z
                cov_z = lam / (2 - lam) * (1 - (1 - lam) ** (2 * i)) * C
                if z @ np.linalg.solve(cov_z, z) > h:
                    hit = i; break
            w = np.flatnonzero(t2 > t2_lim)
            rl_t2.append(w[0] + 1 if len(w) else 3000)
            rl_me.append(hit)
        print(f"  shift {str(shift):<10} average run length: T^2 {np.mean(rl_t2):6.1f}   MEWMA {np.mean(rl_me):6.1f}")


if __name__ == "__main__":
    rng = np.random.default_rng(5)
    part12(rng)
    part34(rng)
    part5(rng)
