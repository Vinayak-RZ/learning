"""Controlling what you can only measure in the lab: inferential control.

Practice script for the lesson electrical/inferential-control.
numpy only. Educational model, synthetic data. Not a control design for any real unit.

Part 1  The synthetic unit: what each signal is
Part 2  Back-off from measurement bias plus control error (worked example by hand)
Part 3  The eight presets: lab only, soft sensor with and without a lab-bias update,
        bias filtering, timestamp alignment, lab delay, sensor lag and sensor error
Part 4  Check: re-run at the moved set-point and count the off-spec time
Part 5  Where the limit comes from: error passes straight through, lag slows the loop
Part 6  Heat treatment: ending a carburising cycle on an estimated case depth
Part 7  Arithmetic on the refinery abstract (author-reported figures)

Run: python3 inferential-control-exercise.py   (about 5 s)
"""
import math
import numpy as np

# ----------------------------------------------------------------------------
# A seeded generator identical to the one in the page's JavaScript, so both
# produce the same synthetic plant, sample for sample.
# ----------------------------------------------------------------------------
def rng_mulberry(seed):
    a = seed & 0xFFFFFFFF

    def u():
        nonlocal a
        a = (a + 0x6D2B79F5) & 0xFFFFFFFF
        t = a
        t = ((t ^ (t >> 15)) * (t | 1)) & 0xFFFFFFFF
        t ^= (t + (((t ^ (t >> 7)) * (t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0

    def g():
        u1 = max(u(), 1e-12)
        u2 = u()
        return math.sqrt(-2.0 * math.log(u1)) * math.cos(2.0 * math.pi * u2)

    return g


def ar1(seed, n, tau, dt):
    """Unit-variance first-order autoregressive noise with time constant tau."""
    g = rng_mulberry(seed)
    phi = math.exp(-dt / tau)
    s = math.sqrt(1.0 - phi * phi)
    x = np.empty(n)
    x[0] = g()
    for i in range(1, n):
        x[i] = phi * x[i - 1] + s * g()
    return x


def white(seed, n):
    g = rng_mulberry(seed)
    return np.array([g() for _ in range(n)])


def quantile(x, q):
    """Linear-interpolation quantile, written out so the JavaScript can copy it."""
    s = np.sort(x)
    pos = q * (len(s) - 1)
    lo = int(math.floor(pos))
    hi = min(lo + 1, len(s) - 1)
    return s[lo] + (s[hi] - s[lo]) * (pos - lo)


# ----------------------------------------------------------------------------
# Part 1. The synthetic unit
# ----------------------------------------------------------------------------
DT = 0.1                 # h, time step
DAYS = 90
N = int(round(DAYS * 24 / DT))
WARM = int(round(5 * 24 / DT))   # first 5 days are not scored
SPEC = 20.0              # ppm, upper limit on the impurity in the product
Y0 = 42.0                # ppm the product would carry with no solvent at all (model offset)
KP = 0.6                 # ppm less impurity per m3/h more solvent circulation
TAU_P = 1.5              # h, process time constant from circulation to quality
THETA_P = 0.5            # h, process dead time
SP_REF = 15.0            # ppm, the set-point every run is simulated at (results shift linearly)

t_h = np.arange(N) * DT
dm = 4.0 * ar1(11, N, 6.0, DT) + 2.0 * np.sin(2 * math.pi * t_h / 24.0)   # measured load changes
w = 2.5 * ar1(12, N, 120.0, DT) + np.where(t_h >= 40 * 24, 3.0, 0.0)      # unmeasured drift + a step on day 40
fast = 0.5 * ar1(13, N, 0.5, DT)                                         # fast effects nothing sees
ess_unit = ar1(14, N, 2.0, DT)                                           # soft-sensor error, unit size
lab_unit = white(15, N)                                                  # lab repeatability, unit size

DEFAULT = dict(mode="soft", bias=True, alpha=0.3, align=True, lab_every=8.0, lab_delay=4.0,
               sig_lab=0.7, sig_ss=1.0, tau_ss=0.5)


def simulate(cfg, sp=SP_REF):
    """One closed-loop run. Returns arrays and the scored error y - SP."""
    c = dict(DEFAULT)
    c.update(cfg)
    nd = int(round(THETA_P / DT))
    th_eff = THETA_P + c["tau_ss"]                 # effective dead time the controller sees
    kc = TAU_P / (KP * 2.0 * th_eff)               # simple tuning: slower sensor, gentler controller
    ti = min(TAU_P, 8.0 * th_eff)
    u = np.empty(N)
    y = np.empty(N)
    yhat = np.empty(N)
    raw = np.empty(N)
    bias_hist = np.empty(N)
    xu = 45.0                                      # circulation after the process lag
    xs = Y0 + dm[0] - KP * xu                      # soft-sensor lag state
    buf = [45.0] * (nd + 1)
    uk = 45.0
    bias = 0.0
    e_prev = None
    k_every = int(round(c["lab_every"] / DT))
    k_delay = int(round(c["lab_delay"] / DT))
    labs = []                                      # (sample index, arrival index, value)
    pending = []
    for k in range(N):
        # plant
        buf.append(uk)
        u_del = buf.pop(0)
        xu += DT / TAU_P * (u_del - xu)
        y[k] = Y0 + dm[k] + w[k] + fast[k] - KP * xu
        # soft sensor: sees load changes and circulation, not the drift, lags and errs
        target = Y0 + dm[k] - KP * xu
        xs += (DT / c["tau_ss"]) * (target - xs) if c["tau_ss"] > 0 else (target - xs)
        raw[k] = xs + c["sig_ss"] * ess_unit[k]
        # lab: sample now, result arrives later
        if k % k_every == 0 and k >= int(round(6 / DT)):
            pending.append((k, k + k_delay, y[k] + c["sig_lab"] * lab_unit[k]))
        arrived = [p for p in pending if p[1] == k]
        pending = [p for p in pending if p[1] != k]
        for (ks, ka, val) in arrived:
            labs.append((ks, ka, val))
            if c["mode"] == "soft" and c["bias"]:
                ref = raw[ks] if c["align"] else raw[k]
                bias += c["alpha"] * ((val - ref) - bias)
            if c["mode"] == "lab":
                uk = min(90.0, max(10.0, uk + 0.5 * (val - sp) / KP))
        bias_hist[k] = bias
        yhat[k] = raw[k] + bias
        # controller acting on the corrected estimate
        if c["mode"] == "soft":
            e = yhat[k] - sp
            if e_prev is None:
                e_prev = e
            uk = min(90.0, max(10.0, uk + kc * ((e - e_prev) + DT / ti * e)))
            e_prev = e
        u[k] = uk
    err = y[WARM:] - sp
    return dict(u=u, y=y, yhat=yhat, raw=raw, bias=bias_hist, labs=labs, err=err, kc=kc, ti=ti)


def score(cfg):
    r = simulate(cfg)
    backoff = quantile(r["err"], 0.99)             # margin so the product is in spec 99% of the time
    sp_new = SPEC - backoff
    u_mean = float(np.mean(r["u"][WARM:])) + (SP_REF - sp_new) / KP
    return dict(r=r, backoff=backoff, sp=sp_new, u=u_mean,
                mean_err=float(np.mean(r["err"])), sd_err=float(np.std(r["err"])))


PRESETS = [
    ("1 Lab results only", dict(mode="lab")),
    ("2 Soft sensor, no lab-bias update", dict(bias=False)),
    ("3 Soft sensor + filtered bias update", dict()),
    ("4 Bias update unfiltered (alpha = 1)", dict(alpha=1.0)),
    ("5 Residual taken at arrival time", dict(align=False)),
    ("6 Lab result 12 h late", dict(lab_delay=12.0)),
    ("7 Slow soft sensor (lag 3 h)", dict(tau_ss=3.0)),
    ("8 Noisy soft sensor (error 2 ppm)", dict(sig_ss=2.0)),
    ("9 Better soft sensor (error 0.3 ppm)", dict(sig_ss=0.3)),
]

if __name__ == "__main__":
    np.set_printoptions(precision=3, suppress=True)
    print("Part 1. Synthetic unit")
    print(f"  {DAYS} days at {DT} h steps; scored from day 5; spec {SPEC:.0f} ppm maximum")
    print(f"  load changes the soft sensor sees: sd {np.std(dm):.2f} ppm; drift it cannot see: sd {np.std(w):.2f} ppm "
          f"(including a +3 ppm step on day 40); fast effects: sd {np.std(fast):.2f} ppm")
    print(f"  gain: {KP} ppm per m3/h, so every 1 ppm of margin costs {1 / KP:.2f} m3/h of circulation")

    print("\nPart 2. Back-off by hand (Skogestad's rule: bias + control error)")
    bias_ppm, ctrl_ppm = 1.0, 2.0
    print(f"  measurement bias {bias_ppm} + control error {ctrl_ppm} = back-off {bias_ppm + ctrl_ppm} ppm -> set-point {SPEC - bias_ppm - ctrl_ppm:.0f} ppm")
    print(f"  halve the control error: back-off {bias_ppm + ctrl_ppm / 2} ppm -> set-point {SPEC - bias_ppm - ctrl_ppm / 2:.0f} ppm, "
          f"saving {(ctrl_ppm / 2) / KP:.2f} m3/h")

    print("\nPart 3. Presets (99% in spec; back-off = 99th percentile of y - SP)")
    base = None
    results = {}
    for name, cfg in PRESETS:
        s = score(cfg)
        results[name] = s
        if base is None:
            base = s["u"]
        print(f"  {name:40s} mean offset {s['mean_err']:+.2f}  sd {s['sd_err']:.2f}  back-off {s['backoff']:5.2f} ppm  "
              f"set-point {s['sp']:5.2f}  circulation {s['u']:5.2f} m3/h  saving vs lab only {100 * (base - s['u']) / base:5.1f}%")

    print("\nPart 4. Check: re-run preset 3 at its moved set-point")
    s3 = results[PRESETS[2][0]]
    r = simulate(dict(), sp=s3["sp"])
    off = float(np.mean(r["y"][WARM:] > SPEC))
    print(f"  set-point {s3['sp']:.2f} ppm: product above {SPEC:.0f} ppm {100 * off:.2f}% of the time; mean circulation {np.mean(r['u'][WARM:]):.2f} m3/h")
    s1 = results[PRESETS[0][0]]
    r1 = simulate(dict(mode="lab"), sp=s3["sp"])
    print(f"  lab-only control at that same set-point: above spec {100 * float(np.mean(r1['y'][WARM:] > SPEC)):.1f}% of the time")

    print("\nPart 5. Where the limit comes from")
    rz = simulate(dict(sig_ss=1.0))
    # the soft-sensor error the controller acts on, against the product's deviation
    est_err = rz["yhat"][WARM:] - rz["y"][WARM:]
    print(f"  preset 3: sd of (estimate - truth) {np.std(est_err):.2f} ppm; sd of (truth - SP) {np.std(rz['err']):.2f} ppm; "
          f"correlation of the two {np.corrcoef(est_err, rz['err'])[0, 1]:+.2f}")
    for tau in (0.0, 0.5, 1.0, 2.0, 3.0):
        s = score(dict(tau_ss=tau))
        print(f"  sensor lag {tau:3.1f} h: controller gain {s['r']['kc']:.2f} (m3/h)/ppm, reset {s['r']['ti']:.2f} h, back-off {s['backoff']:.2f} ppm")
    for sig in (0.0, 0.3, 1.0, 2.0, 3.0):
        s = score(dict(sig_ss=sig))
        print(f"  sensor error sd {sig:3.1f} ppm: back-off {s['backoff']:.2f} ppm, circulation {s['u']:.2f} m3/h")
    for a in (0.1, 0.3, 0.6, 1.0):
        s = score(dict(alpha=a))
        print(f"  bias filter alpha {a:3.1f}: back-off {s['backoff']:.2f} ppm")

    print("\nPart 6. Carburising: end the cycle on an estimated case depth")
    R, Q, D0 = 8.314, 148000.0, 2.3e-5
    T_NOM = 930.0
    D = lambda T: D0 * math.exp(-Q / (R * (T + 273.15)))
    SCALE = 3.2                                   # depth (mm) = 3.2 x sqrt(D t) in mm; one-point scale, synthetic
    depth = lambda T, t_h_: SCALE * math.sqrt(D(T) * t_h_ * 3600.0) * 1e3
    XMIN = 0.80
    print(f"  D at {T_NOM:.0f} C = {D(T_NOM):.3e} m2/s; depth 0.80 mm needs {(XMIN / SCALE / 1e3) ** 2 / D(T_NOM) / 3600:.2f} h at constant temperature")
    # by hand: margin from spread, time from depth squared
    for sd_mm in (0.05, 0.025):
        aim = XMIN + 2.33 * sd_mm
        t_aim = (aim / SCALE / 1e3) ** 2 / D(T_NOM) / 3600
        print(f"  depth spread sd {sd_mm:.3f} mm -> aim {aim:.4f} mm -> {t_aim:.3f} h")
    t_a = ((XMIN + 2.33 * 0.05) / SCALE / 1e3) ** 2 / D(T_NOM) / 3600
    t_b = ((XMIN + 2.33 * 0.025) / SCALE / 1e3) ** 2 / D(T_NOM) / 3600
    print(f"  time saved by halving the spread: {100 * (t_a - t_b) / t_a:.1f}% (time goes as depth squared)")

    # Monte Carlo over 2000 loads
    NL = 2000
    g = rng_mulberry(21)
    dT_load = np.array([5.0 * g() for _ in range(NL)])           # real load-to-load temperature differences, logged
    tc_drift = 6.0 * ar1(22, NL, 100.0, 1.0)                    # thermocouple drift: logged = real - drift
    scatter = np.exp(0.03 * np.array([g() for _ in range(NL)]))  # carbon potential, alloy: nobody logs it
    coupon = np.array([0.02 * g() for _ in range(NL)])           # coupon check repeatability, mm

    def fixed_time(t):
        return np.array([depth(T_NOM + dT_load[i], t) * scatter[i] for i in range(NL)])

    q1 = quantile(fixed_time(1.0)[50:], 0.01)
    t_fixed = (XMIN / q1) ** 2
    xf = fixed_time(t_fixed)[50:]

    def inferential(aim, update=True, alpha=0.3, delay=2):
        b = 0.0
        times = np.empty(NL)
        x = np.empty(NL)
        est_at_end = np.empty(NL)
        for i in range(NL):
            T_log = T_NOM + dT_load[i] - tc_drift[i]
            target = aim - b
            times[i] = (target / SCALE / 1e3) ** 2 / D(T_log) / 3600
            x[i] = depth(T_NOM + dT_load[i], times[i]) * scatter[i]
            est_at_end[i] = target
            j = i - delay                                         # coupon result for load j arrives now
            if update and j >= 0:
                meas = x[j] + coupon[j]
                b += alpha * ((meas - est_at_end[j]) - b)
        return times[50:], x[50:]

    def find_aim(**kw):
        lo, hi = 0.6, 1.4
        for _ in range(60):
            mid = 0.5 * (lo + hi)
            _, x = inferential(mid, **kw)
            if quantile(x, 0.01) < XMIN:
                lo = mid
            else:
                hi = mid
        return hi

    print(f"  fixed time for 99% of loads >= {XMIN} mm: {t_fixed:.3f} h; depth mean {np.mean(xf):.3f} mm, sd {np.std(xf):.3f} mm")
    for label, kw in (("estimate from the logged trace, no coupon update", dict(update=False)),
                      ("estimate + coupon bias update (alpha 0.3, 2 loads late)", dict(update=True))):
        aim = find_aim(**kw)
        tt, xx = inferential(aim, **kw)
        print(f"  {label}: aim {aim:.4f} mm, mean time {np.mean(tt):.3f} h ({100 * (t_fixed - np.mean(tt)) / t_fixed:.1f}% shorter than fixed), "
              f"depth mean {np.mean(xx):.3f} sd {np.std(xx):.3f} mm, below {XMIN} mm {100 * np.mean(xx < XMIN):.1f}%")

    print("\nPart 7. Arithmetic on the refinery abstract (author-reported, not verified)")
    print(f"  amine: about 10 m3/h is roughly 23%  -> implied circulation before about {10 / 0.23:.0f} m3/h")
    print(f"  steam: 1,656 kg/h is 4.7%            -> implied reboiler steam before about {1656 / 0.047 / 1000:.1f} t/h (both trains)")
