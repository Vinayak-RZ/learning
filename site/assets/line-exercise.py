"""
Process line practice set: stops, buffers, blocking/starving, OEE and capability studies.

EDUCATIONAL MODEL ONLY. Every number here is an illustrative assumption, not data from
any real plant, and nothing in this file is a commissioning rule or a PLC program.

Model (two stations in series, after the deterministic-processing-time line in
Gershwin's MIT 2.852 notes):
  * time advances in steps of one cycle (tau = 1 minute); a working station makes 1 part/step
  * station 1 is never starved (raw material always there); station 2 is never blocked
  * buffer between them holds at most N parts; N = 0 means a rigidly linked pair
  * each step: station 2 takes a part if it is up and the buffer is not empty;
    then station 1 puts a part in if it is up and there is room
  * operation-dependent failures: only a station that WORKED this step can fail,
    with probability p = tau / MTTF (MTTF counted in working time)
  * a down station is repaired with probability r = tau / MTTR each step (geometric repair)
  * every station-step is classified exactly once: down, working, blocked (st.1) or starved (st.2)
Needs: Python 3.9+ and numpy. Runs in well under a minute.
"""
import numpy as np

TAU_MIN = 1.0           # cycle time, minutes per part (ideal rate 60 parts/h)
RATE_H = 60.0 / TAU_MIN
CASES = {               # (MTTF, MTTR) in minutes; all give isolated efficiency 0.9
    "short stops": (18.0, 2.0),
    "long stops": (180.0, 20.0),
    "very long stops": (540.0, 60.0),
}


def exact_rate(p1, r1, p2, r2, N):
    """Exact long-run output (parts per step) by solving the Markov chain of the rules above."""
    S = [(a1, a2, n) for a1 in (0, 1) for a2 in (0, 1) for n in range(N + 1)]
    idx = {s: i for i, s in enumerate(S)}
    P = np.zeros((len(S), len(S)))
    w2 = np.zeros(len(S))
    for (a1, a2, n) in S:
        i = idx[(a1, a2, n)]
        if N == 0:
            W1 = W2 = (a1 == 1 and a2 == 1)
            nn = 0
        else:
            W2 = (a2 == 1 and n > 0)
            m = n - int(W2)
            W1 = (a1 == 1 and m < N)
            nn = m + int(W1)
        w2[i] = W2

        def moves(a, W, p, r):
            if a == 0:
                return [(1, r), (0, 1 - r)]
            return [(0, p), (1, 1 - p)] if W else [(1, 1.0)]

        for b1, q1 in moves(a1, W1, p1, r1):
            for b2, q2 in moves(a2, W2, p2, r2):
                P[i, idx[(b1, b2, nn)]] += q1 * q2
    A = P.T - np.eye(len(S))
    A[-1, :] = 1.0
    b = np.zeros(len(S))
    b[-1] = 1.0
    pi = np.linalg.solve(A, b)
    return float(pi @ w2)


def simulate(m1, m2, N, days=30, burn_days=1, reps=20, seed=7, repair="geometric"):
    """Vectorised over replications. Returns output rate per rep and state fractions."""
    rng = np.random.default_rng(seed)
    (mttf1, mttr1), (mttf2, mttr2) = m1, m2
    p = np.array([TAU_MIN / mttf1, TAU_MIN / mttf2])
    r = np.array([TAU_MIN / mttr1, TAU_MIN / mttr2])
    mttr = np.array([mttr1, mttr2])
    steps = int(days * 24 * 60 / TAU_MIN)
    burn = int(burn_days * 24 * 60 / TAU_MIN)
    up = np.ones((reps, 2), bool)          # start: both up, buffer empty (then burn-in)
    left = np.zeros((reps, 2))             # remaining repair steps (deterministic repair)
    n = np.zeros(reps, int)
    out = np.zeros(reps)
    # state counters: [down, working, blocked/starved] per station
    cnt = np.zeros((reps, 2, 3))
    for t in range(burn + steps):
        u = rng.random((reps, 2))
        if N == 0:
            W = up[:, 0] & up[:, 1]
            W1 = W2 = W
        else:
            W2 = up[:, 1] & (n > 0)
            n = n - W2
            W1 = up[:, 0] & (n < N)
            n = n + W1
        if t >= burn:
            out += W2
            for k, Wk in ((0, W1), (1, W2)):
                cnt[:, k, 0] += ~up[:, k]
                cnt[:, k, 1] += Wk
                cnt[:, k, 2] += up[:, k] & ~Wk
        Wk = np.stack([W1, W2], 1)
        fail = Wk & (u < p)
        if repair == "geometric":
            fix = ~up & (u < r)
        else:  # deterministic repair: exactly MTTR steps
            left = np.where(~up, left - 1, left)
            fix = ~up & (left <= 0)
        up = (up & ~fail) | fix
        left = np.where(fail, mttr, left)
    rate = out / steps * RATE_H
    frac = cnt / steps
    return rate, frac


def ci(x):
    m = x.mean()
    h = 1.96 * x.std(ddof=1) / np.sqrt(len(x))
    return m, h


if __name__ == "__main__":
    print("PART 1 · Zero buffer: what 'multiply the availabilities' does and does not mean")
    mttf, mttr = CASES["long stops"]
    p, r = TAU_MIN / mttf, TAU_MIN / mttr
    e = r / (r + p)
    print(f"  isolated efficiency of each station e = MTTF/(MTTF+MTTR) = {e:.3f} -> {RATE_H*e:.1f} parts/h alone")
    print(f"  time-dependent failures, independent stations: e1*e2 = {e*e:.4f} -> {RATE_H*e*e:.2f} parts/h")
    print(f"  operation-dependent failures, Buzacott 1/(1+p1/r1+p2/r2) = {1/(1+2*p/r):.4f} -> {RATE_H/(1+2*p/r):.2f} parts/h")
    print(f"  exact chain of this file's rules, N=0: {RATE_H*exact_rate(p, r, p, r, 0):.2f} parts/h")

    print("\nPART 2 · Exact output (parts/h) vs buffer size, same 0.9 efficiency, different stop lengths")
    Ns = [0, 1, 5, 10, 20, 60, 120]
    print("  N:              " + "".join(f"{N:>7d}" for N in Ns))
    for name, (mttf, mttr) in CASES.items():
        p, r = TAU_MIN / mttf, TAU_MIN / mttr
        row = [RATE_H * exact_rate(p, r, p, r, N) for N in Ns]
        print(f"  {name:<16s}" + "".join(f"{v:7.2f}" for v in row))
    print(f"  infinite-buffer limit for equal stations: {RATE_H*0.9:.1f} parts/h (approached slowly)")

    print("\nPART 3 · Simulation vs exact (30 simulated days after 1 day burn-in, 20 seeded replications)")
    for name, N in (("short stops", 10), ("long stops", 10), ("very long stops", 10), ("long stops", 60)):
        m = CASES[name]
        rate, frac = simulate(m, m, N)
        mu, h = ci(rate)
        p, r = TAU_MIN / m[0], TAU_MIN / m[1]
        print(f"  {name:<16s} N={N:<3d} sim {mu:6.2f} ± {h:4.2f} /h (95% CI over reps) · exact {RATE_H*exact_rate(p, r, p, r, N):6.2f} /h")
    rate, frac = simulate(CASES["long stops"], CASES["long stops"], 10)
    f = frac.mean(0)
    print("  state accounting, long stops N=10 (fractions of time, each step counted once):")
    print(f"    station 1: down {f[0,0]:.3f} · working {f[0,1]:.3f} · blocked {f[0,2]:.3f} · sum {f[0].sum():.3f}")
    print(f"    station 2: down {f[1,0]:.3f} · working {f[1,1]:.3f} · starved {f[1,2]:.3f} · sum {f[1].sum():.3f}")
    print(f"    lost output at station 2 = down + starved = {f[1,0]+f[1,2]:.3f} of the time "
          f"(adding station 1's down time as well would count the same lost minutes twice)")

    print("\nPART 4 · Two ways to raise station 1 from 0.900 to 0.947 (station 2 stays 'long stops')")
    p2, r2 = 1 / 180, 1 / 20
    for lab, (mttf, mttr) in (("halve MTTR (180/10)", (180, 10)), ("double MTTF (360/20)", (360, 20))):
        row = [RATE_H * exact_rate(1 / mttf, 1 / mttr, p2, r2, N) for N in (0, 10, 60)]
        print(f"  {lab:<22s} N=0 {row[0]:.2f} · N=10 {row[1]:.2f} · N=60 {row[2]:.2f} parts/h")
    # Same check by simulation: 40 reps x 60 days, common random numbers (same seed for both designs),
    # so the per-rep difference has a much tighter interval than either rate alone.
    a, _ = simulate((180, 10), (180, 20), 10, days=60, reps=40, seed=11)
    b, _ = simulate((360, 20), (180, 20), 10, days=60, reps=40, seed=11)
    (ma, ha), (mb, hb), (md, hd) = ci(a), ci(b), ci(a - b)
    print(f"  simulated, N=10, 40 reps x 60 days: halve MTTR {ma:.2f} ± {ha:.2f} · double MTTF {mb:.2f} ± {hb:.2f}"
          f" · paired difference {md:+.2f} ± {hd:.2f} parts/h")
    print(f"  check for practice task 2 (MTTF 90, MTTR 10 on both, N=10): exact {RATE_H*exact_rate(1/90, 1/10, 1/90, 1/10, 10):.2f} parts/h")

    print("\nPART 5 · Same mean repair time, different repair distribution (simulation only, long stops, N=10, 40 reps x 60 days)")
    rates = {}
    for rep in ("geometric", "deterministic"):
        rates[rep], _ = simulate(CASES["long stops"], CASES["long stops"], 10, days=60, reps=40, seed=11, repair=rep)
        mu, h = ci(rates[rep])
        print(f"  {rep:<13s} repair: {mu:6.2f} ± {h:4.2f} parts/h")
    md, hd = ci(rates["deterministic"] - rates["geometric"])
    print(f"  paired difference (same seed): {md:+.2f} ± {hd:.2f} parts/h")

    print("\nPART 6 · Takt, cycle, good-output rate and OEE for one illustrative shift")
    shift, breaks, down = 480, 30, 45            # minutes
    ideal_ct_s, total, good, demand = 60, 380, 370, 360
    ppt = shift - breaks
    run = ppt - down
    A = run / ppt
    Pf = total * ideal_ct_s / 60 / run
    Q = good / total
    print(f"  planned production time {ppt} min · run time {run} min")
    print(f"  takt = {ppt} min / {demand} parts = {ppt*60/demand:.0f} s per part (demand pace)")
    print(f"  availability {A:.3f} · performance {Pf:.3f} · quality {Q:.3f} · OEE {A*Pf*Q:.3f}")
    print(f"  check: good parts x ideal cycle / planned time = {good*ideal_ct_s/60/ppt:.3f}")
    print(f"  good output rate {good/ppt*60:.1f} parts/h vs demand {demand/ppt*60:.1f} parts/h")
    print(f"  rate needed to ship 30/h at 0.90 line efficiency: {30/0.9:.1f} parts/h gross")

    print("\nPART 7 · What a 50-part capability study can tell you (simulated studies, fixed seed)")
    rng = np.random.default_rng(11)
    LSL, USL, n, studies = -15.0, 15.0, 50, 4000     # deviation from nominal, micrometres

    def cpk(x, s):
        m = x.mean()
        return min(USL - m, m - LSL) / (3 * s)

    for sigma, mu, label in ((3.0, 3.0, "true Cpk 1.33"), (2.4, 3.0, "true Cpk 1.67")):
        est = np.array([cpk(x, x.std(ddof=1)) for x in rng.normal(mu, sigma, (studies, n))])
        lo, med, hi = np.percentile(est, [5, 50, 95])
        print(f"  {label} (mean +{mu:.0f} um, sigma {sigma} um): 5th/50th/95th percentile of the estimate = "
              f"{lo:.2f} / {med:.2f} / {hi:.2f} · studies reading >= 1.67: {np.mean(est >= 1.67):.0%}")
    # a warm-up drift during the study: part-to-part spread small, mean walks as the machine warms
    k = np.arange(n)
    x = -4.0 + 8.0 * (1 - np.exp(-k / 12.0)) + rng.normal(0.0, 2.0, n)
    s_within = np.mean(np.abs(np.diff(x))) / 1.128          # moving-range estimate of short-term sigma
    s_overall = x.std(ddof=1)
    print(f"  warm-up drift study: sigma within (moving range) {s_within:.2f} um · overall {s_overall:.2f} um"
          f" · index with within sigma {cpk(x, s_within):.2f} vs with overall sigma {cpk(x, s_overall):.2f}"
          f" · first 5 parts mean {x[:5].mean():+.1f} um vs last 5 {x[-5:].mean():+.1f} um")
