"""Base rates and alarm precision (numpy only).

Part 1  Bayes in natural frequencies: the textbook case and the plant case.
Part 2  Precision against prevalence for one fixed detector.
Part 3  Threshold from an alarms-per-shift budget vs from a sensitivity target.
Part 4  Blank tests: estimating the false-alarm rate, with an exact interval.
Part 5  Pitfalls: contaminated "clean" windows, and seasonality.
Part 6  Precision drifts when the reject rate changes, with the same model.

Detector scores are made up: clean ~ Normal(0, 1), faulty ~ Normal(2.5, 1).
Run:  python3 baserates-exercise.py
"""
import math
import numpy as np

rng = np.random.default_rng(20)
SHIFT_CHECKS = 480          # one check a minute for an 8-hour shift
SEP = 2.5                   # how far faulty scores sit above clean ones


def precision(prev, sens, fpr):
    tp, fp = prev * sens, (1 - prev) * fpr
    return tp / (tp + fp)


def table(n, prev, sens, fpr):
    pos = n * prev
    tp, fp = pos * sens, (n - pos) * fpr
    return pos, tp, n - pos, fp, tp / (tp + fp)


def phi_cdf(x):
    return 0.5 * (1 + math.erf(x / math.sqrt(2)))


def binom_cdf(k, n, p):
    return sum(math.comb(n, i) * p ** i * (1 - p) ** (n - i) for i in range(k + 1))


def clopper_pearson(k, n, conf=0.95):
    a = (1 - conf) / 2

    def solve(f, lo=0.0, hi=1.0):
        for _ in range(80):
            mid = (lo + hi) / 2
            lo, hi = (mid, hi) if f(mid) > 0 else (lo, mid)
        return (lo + hi) / 2
    lower = 0.0 if k == 0 else solve(lambda p: a - (1 - binom_cdf(k - 1, n, p)))
    upper = 1.0 if k == n else solve(lambda p: binom_cdf(k, n, p) - a)
    return lower, upper


if __name__ == "__main__":
    print("Part 1  natural frequencies")
    for name, n, prev, sens, fpr in [("textbook", 1000, 0.05, 0.95, 0.10), ("plant", 1000, 0.02, 0.90, 0.05)]:
        pos, tp, neg, fp, pr = table(n, prev, sens, fpr)
        print(f"  {name:8s}: of {n}, {pos:.0f} real; caught {tp:.1f}; false alarms {fp:.1f} of {neg:.0f}; precision {pr:.3f}")

    print("\nPart 2  precision vs prevalence (sens 0.90, FPR 0.05)")
    for prev in [0.5, 0.2, 0.1, 0.05, 0.02, 0.01, 0.005, 0.001]:
        print(f"  prevalence {prev:6.3f}: precision {precision(prev, 0.90, 0.05):.3f}   with FPR 0.01: {precision(prev, 0.90, 0.01):.3f}")

    print("\nPart 3  thresholds (prevalence 2%, 480 checks per shift)")
    blanks = rng.standard_normal(20 * SHIFT_CHECKS)               # 20 known-clean shifts
    for label, thr in [("sensitivity target 95%", SEP - 1.6449),
                       ("budget 2 false alarms/shift", np.quantile(blanks, 1 - 2 / (SHIFT_CHECKS * 0.98)))]:
        fpr, sens = 1 - phi_cdf(thr), 1 - phi_cdf(thr - SEP)
        fa = SHIFT_CHECKS * 0.98 * fpr
        print(f"  {label:28s}: threshold {thr:.2f}, sens {sens:.3f}, FPR {fpr:.4f}, false alarms/shift {fa:.1f}, precision {precision(0.02, sens, fpr):.3f}")

    print("\nPart 4  blank tests")
    for k, n in [(0, 265), (3, 265), (29, 265), (2, 960)]:
        lo, hi = clopper_pearson(k, n)
        print(f"  {k:2d} false alarms in {n} blanks: FPR {k / n:.4f}, 95% interval {lo:.4f} to {hi:.4f}")
    print(f"  rule of three for 0/265: upper ~ {3 / 265:.4f}")

    print("\nPart 5  pitfalls (budget threshold from 'clean' history)")
    true_clean = rng.standard_normal(9600)
    for contam in [0.0, 0.01, 0.03]:
        m = rng.random(9600) < contam
        hist = np.where(m, true_clean + SEP, true_clean)
        thr = np.quantile(hist, 1 - 2 / (SHIFT_CHECKS * 0.98))
        print(f"  {contam:4.0%} hidden faults in 'clean' windows: threshold {thr:.2f}, true FPR {1 - phi_cdf(thr):.4f}, sens {1 - phi_cdf(thr - SEP):.3f}")
    thr = np.quantile(true_clean, 1 - 2 / (SHIFT_CHECKS * 0.98))
    for shift in [0.0, 0.3]:
        fpr = 1 - phi_cdf(thr - shift)
        print(f"  clean scores shifted by {shift:.1f} (summer vs winter blanks): FPR {fpr:.4f}, false alarms/shift {SHIFT_CHECKS * 0.98 * fpr:.1f}")

    print("\nPart 6  same model, reject rate changes (sens 0.90, FPR 0.05)")
    for prev in [0.02, 0.05, 0.01]:
        a = SHIFT_CHECKS * (prev * 0.90 + (1 - prev) * 0.05)
        print(f"  reject rate {prev:.0%}: precision {precision(prev, 0.90, 0.05):.3f}, alarms/shift {a:.1f}")
