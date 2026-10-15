"""
Exercise for the lesson "Statistical process control: hearing the process's own voice"
(site/topics/manufacturing/statistical-process-control.html, downloadable from that page).

ALL DATA IS SYNTHETIC: a made-up carburising furnace held at 930 degC, spec 930 +/- 6 degC.

Part 1  Phase I: estimate the centre line and sigma (X-bar/R with n = 5, and I-MR with n = 1).
Part 2  Phase II: inject a 1-sigma shift and see when Shewhart (with and without run rules),
        EWMA and CUSUM first signal.
Part 3  Average run length (ARL) by Monte Carlo, against the textbook values.
Part 4  Capability: Cp, Cpk (within-subgroup sigma) and Pp, Ppk (overall sigma).
Part 5  The autocorrelation trap: a perfectly stable but "sticky" process on an I chart.

Only needs numpy. Run:  python3 spc-exercise.py
"""
import numpy as np

TARGET, SIGMA, LSL, USL = 930.0, 1.5, 924.0, 936.0
PHASE1, PHASE2, SHIFT_AT = 25, 50, 10
D2 = {2: 1.128, 5: 2.326}            # E[range] / sigma for samples of size 2 and 5
LAMBDA, L = 0.2, 3.0                 # EWMA weight and limit width
K, H = 0.5, 5.0                      # CUSUM reference value and decision interval (in sigma units)


def make(rng, n, delta=0.0, phi=0.0, offset=0.5):
    """(PHASE1 + PHASE2) subgroups of size n. Mean steps up by delta*sigma at Phase II point SHIFT_AT."""
    groups, e = [], 0.0
    for i in range(PHASE1 + PHASE2):
        mu = TARGET + offset * SIGMA + (delta * SIGMA if i >= PHASE1 + SHIFT_AT else 0.0)
        g = []
        for _ in range(n):
            e = phi * e + np.sqrt(1 - phi ** 2) * rng.normal()
            g.append(mu + SIGMA * e)
        groups.append(g)
    return np.array(groups)


def phase_one(groups):
    n = groups.shape[1]
    p1 = groups[:PHASE1]
    centre = p1.mean()
    if n == 1:
        x = p1[:, 0]
        sigma = np.abs(np.diff(x)).mean() / D2[2]          # average moving range / d2
    else:
        sigma = (p1.max(1) - p1.min(1)).mean() / D2[n]      # average range / d2
    return centre, sigma, p1.std(ddof=1)


def we_rules(z):
    """Western Electric rules 1-4. z = (point - centre) / sigma_point. Returns first index that fires per point."""
    hits = np.zeros(len(z), bool)
    for i in range(len(z)):
        if abs(z[i]) > 3:
            hits[i] = True
            continue
        for s in (1, -1):
            l3, l5, l8 = s * z[max(0, i - 2):i + 1], s * z[max(0, i - 4):i + 1], s * z[max(0, i - 7):i + 1]
            if (len(l3) == 3 and (l3 > 2).sum() >= 2 and l3[-1] > 2) or \
               (len(l5) == 5 and (l5 > 1).sum() >= 4 and l5[-1] > 1) or \
               (len(l8) == 8 and (l8 > 0).all()):
                hits[i] = True
    return hits


def ewma_signal(x, mu, s):
    z, out = mu, []
    for i, v in enumerate(x, 1):
        z = LAMBDA * v + (1 - LAMBDA) * z
        width = L * s * np.sqrt(LAMBDA / (2 - LAMBDA) * (1 - (1 - LAMBDA) ** (2 * i)))
        out.append(abs(z - mu) > width)
    return np.array(out)


def cusum_signal(x, mu, s):
    cp = cm = 0.0
    out = []
    for v in x:
        cp = max(0.0, v - (mu + K * s) + cp)
        cm = max(0.0, (mu - K * s) - v + cm)
        out.append(cp > H * s or cm > H * s)
    return np.array(out)


def first_after(flags, start):
    idx = np.flatnonzero(flags[start:])
    return int(idx[0]) if len(idx) else None


def part12(rng):
    print("Part 1 + 2: Phase I limits, then a 1-sigma mean shift at Phase II point", SHIFT_AT)
    for n in (5, 1):
        g = make(rng, n, delta=1.0)
        centre, sigma, _ = phase_one(g)
        x = g.mean(1)
        s = sigma / np.sqrt(n)
        z = (x - centre) / s
        start = PHASE1 + SHIFT_AT
        label = "X-bar (n=5)" if n == 5 else "Individuals (n=1)"
        print(f"  {label:<18} centre {centre:7.2f}  sigma-hat {sigma:4.2f}  limits {centre - 3 * s:7.2f} .. {centre + 3 * s:7.2f}")
        for name, flags in [("Shewhart 3-sigma only", np.abs(z) > 3), ("Shewhart + WE rules", we_rules(z)),
                            ("EWMA lambda=0.2", ewma_signal(x, centre, s)), ("CUSUM k=0.5 h=5", cusum_signal(x, centre, s))]:
            false = int(flags[PHASE1:start].sum())
            d = first_after(flags, start)
            print(f"      {name:<22} first signal {'never' if d is None else f'{d} points after the shift'}"
                  f"   (false alarms before it: {false})")


def part3(rng, runs=2000, cap=5000):
    print("\nPart 3: average run length, known parameters, individual points")
    print(f"  {'shift':>6} {'Shewhart':>9} {'EWMA':>7} {'CUSUM':>7}")
    for delta in (0.0, 0.5, 1.0, 2.0, 3.0):
        rl = {"s": [], "e": [], "c": []}
        for _ in range(runs if delta else runs // 4):
            x = delta + rng.normal(size=cap)
            s = np.flatnonzero(np.abs(x) > 3)
            rl["s"].append(s[0] + 1 if len(s) else cap)
            e = ewma_signal(x[:2000], 0.0, 1.0); w = np.flatnonzero(e)
            rl["e"].append(w[0] + 1 if len(w) else 2000)
            c = cusum_signal(x[:2000], 0.0, 1.0); w = np.flatnonzero(c)
            rl["c"].append(w[0] + 1 if len(w) else 2000)
        print(f"  {delta:>5.1f}s {np.mean(rl['s']):>9.1f} {np.mean(rl['e']):>7.1f} {np.mean(rl['c']):>7.1f}")
    print("  (Theory for Shewhart: 1/0.0027 = 370 in control, about 44 for a 1-sigma shift.)")


def part4(rng):
    print("\nPart 4: capability, spec 924..936 degC, process 0.5 sigma above target")
    g = make(rng, 5)
    centre, sigma, overall = phase_one(g)
    cp, cpk = (USL - LSL) / (6 * sigma), min(USL - centre, centre - LSL) / (3 * sigma)
    pp, ppk = (USL - LSL) / (6 * overall), min(USL - centre, centre - LSL) / (3 * overall)
    print(f"  centre {centre:.2f}, within sigma {sigma:.2f}, overall sigma {overall:.2f}")
    print(f"  Cp {cp:.2f}  Cpk {cpk:.2f}  Pp {pp:.2f}  Ppk {ppk:.2f}")


def part5(rng):
    print("\nPart 5: the autocorrelation trap (no change at all, phi = 0.8, I chart + WE rules)")
    for phi in (0.0, 0.8):
        hits = []
        for _ in range(200):
            g = make(rng, 1, phi=phi)
            centre, sigma, overall = phase_one(g)
            z = (g[:, 0] - centre) / sigma
            hits.append(we_rules(z)[PHASE1:].mean())
        print(f"  phi = {phi}: {np.mean(hits):.1%} of Phase II points raise a signal")


if __name__ == "__main__":
    rng = np.random.default_rng(1)
    part12(rng)
    part3(rng)
    part4(rng)
    part5(rng)
