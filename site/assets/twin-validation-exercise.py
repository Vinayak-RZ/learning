"""
Validating a digital twin of core equipment: beyond "it runs".

EDUCATIONAL MODEL ONLY. Every furnace, load, probe and oil in this script is SYNTHETIC: made-up
numbers chosen to show the mechanisms. Nothing here is a process specification, a pyrometry
procedure, a quench-oil test or a control design.

A batch furnace plus an oil quench, and a twin of each. The "measured reference runs" are produced
by a hidden "plant" model with noise added. The twins are then put through four checks:
  L1 it builds      the parameter set is complete, positive and in physical units
  L2 it runs        the simulation finishes, stays finite and settles in the hold
  L3 it matches     each measured signal sits inside a tolerance band set from measurement
                    uncertainty, phase by phase, on reference runs it was and was not fitted to
  L4 hard physics   separate targeted tests: long-hold energy balance (lining losses), cool-down
                    time (lining mass), a load-mass difference test, and a quench-probe cooling curve

Furnace model (temperatures in deg C, powers in W, capacities in J/K, conductances in W/K):
  Cg  dTg/dt  = P - Ggw(Tg - Tw1) - Gd(Tg - Ta) - q_load
  Cw1 dTw1/dt = Ggw(Tg - Tw1) - G12(Tw1 - Tw2)          hot face of the lining
  Cw2 dTw2/dt = G12(Tw1 - Tw2) - G2a(Tw2 - Ta)          backup insulation
  C_load dTl/dt = q_load = krad((Tg+273.15)^4 - (Tl+273.15)^4) + hc(Tg - Tl)
  tau dTtc/dt = Tg - Ttc                                 control thermocouple lag
  C_load = (m_load * cpx + m_basket) * cp(Tl)            cpx = 1 for real steel
A PI controller drives P (0 to 150 kW) to follow a 5 K/min ramp to 860 C, then holds. Power off ends
the hold. Probe model: a 12.5 mm nickel-alloy cylinder (the ISO 9950 probe size), radial conduction
in 12 shells, surface heat-transfer coefficient h(T_surface) into 60 C oil.

Needs Python 3.9+ and numpy. Takes about two minutes, most of it in the fits (part 5 and 6).
"""
import numpy as np

SIGMA = 5.670374419e-8   # W m^-2 K^-4 (CODATA, exact)
K0, TA, DT = 273.15, 25.0, 10.0
KP, TI, PMAX = 4000.0, 600.0, 150e3


def cp_steel(T):
    """Illustrative heat capacity of steel, J/(kg K), rising with temperature (deg C)."""
    return 460.0 + 0.2 * T


# ---------- the hidden plant (synthetic truth) ----------
PLANT = dict(Cg=3.0e5, Cw1=1.2e6, Cw2=2.8e6, Ggw=400.0, G12=60.0, G2a=60.0, Gd=8.0,
             krad=SIGMA * 4.0 * 0.5, hc=40.0, tau=60.0, mb=250.0, cpx=1.0)
RUNS = {  # name: (power off at s, end at s, load kg, noise seed)
    "A": (16 * 3600, 24 * 3600, 1000.0, 11),   # commissioning run: long hold, cool-down, load thermocouple
    "B": (6 * 3600, 10 * 3600, 500.0, 23),     # held-out run: half load, production-length hold
}


def setpoint(t):
    return min(TA + 5.0 / 60.0 * t, 860.0)


def furnace(p, run, P_ext=None, m_load=None):
    """Simulate one run. P_ext=None: closed loop (twin gets its own copy of the PI and the set-point).
    P_ext=array: open loop (twin is driven by the measured power). Returns columns t, Ttc, P, Tl, Tg."""
    t_off, t_end, m_run, _ = RUNS[run]
    m_load = m_run if m_load is None else m_load
    n = int(t_end / DT) + 1
    Tg = Tw1 = Tw2 = Tl = Ttc = TA
    I = 0.0
    out = np.zeros((n, 5))
    Cg, Cw1, Cw2, Ggw, G12, G2a, Gd = (p[k] for k in ("Cg", "Cw1", "Cw2", "Ggw", "G12", "G2a", "Gd"))
    krad, hc, tau, mb, cpx = p["krad"], p["hc"], p["tau"], p["mb"], p["cpx"]
    for i in range(n):
        t = i * DT
        if P_ext is not None:
            P = P_ext[i]
        elif t >= t_off:
            P = 0.0
        else:
            e = setpoint(t) - Ttc
            u = KP * e + I
            P = min(max(u, 0.0), PMAX)
            if 0.0 < u < PMAX:
                I += KP / TI * e * DT
        out[i] = (t, Ttc, P, Tl, Tg)
        Cl = (m_load * cpx + mb) * cp_steel(Tl)
        ql = krad * ((Tg + K0) ** 4 - (Tl + K0) ** 4) + hc * (Tg - Tl)
        qw = Ggw * (Tg - Tw1)
        q12 = G12 * (Tw1 - Tw2)
        dg = (P - qw - Gd * (Tg - TA) - ql) / Cg
        Tw1 += DT * (qw - q12) / Cw1
        Tw2 += DT * (q12 - G2a * (Tw2 - TA)) / Cw2
        Tg += DT * dg
        Tl += DT * ql / Cl
        Ttc += DT * (Tg - Ttc) / tau
    return out


def rng_mulberry(seed):
    """Small seeded generator, identical to the one in the page's JavaScript."""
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
        return np.sqrt(-2.0 * np.log(u1)) * np.cos(2.0 * np.pi * u2)
    return g


def measure_furnace(run):
    """Synthetic 'measured' reference run: plant + noise (0.5 K on each thermocouple, 0.3% on power)."""
    o = furnace(PLANT, run)
    g = rng_mulberry(RUNS[run][3])
    m = o.copy()
    for i in range(len(m)):
        m[i, 1] += 0.5 * g()
        m[i, 2] = max(0.0, m[i, 2] * (1 + 0.003 * g()))
        m[i, 3] += 0.5 * g()
    return m


# ---------- tolerance bands from measurement uncertainty ----------
def u_temp(T, rate, u_time):
    """Standard uncertainty (K) of comparing a twin with a thermocouple reading:
    sensor tolerance (special-limits type K: 1.1 K or 0.4%, whichever is greater, read as a
    rectangular limit, so divided by sqrt 3), 0.5 K reading noise, and a timing term rate * u_time."""
    tol = np.maximum(1.1, 0.004 * np.abs(T))
    return np.sqrt((tol / np.sqrt(3)) ** 2 + 0.5 ** 2 + (rate * u_time) ** 2)


def u_power(P):
    """Power analyser assumed good to 1% of reading + 0.2 kW (rectangular limit)."""
    return (0.01 * np.abs(P) + 200.0) / np.sqrt(3)


def smooth(x, w):
    return np.convolve(x, np.ones(w) / w, "same")


def movmean(x, w=60):
    c = np.convolve(x, np.ones(w) / w, "valid")
    return np.concatenate([np.full(w - 1, np.nan), c])


def phases(run, t):
    t_off = RUNS[run][0]
    return {"heat-up": t < 4 * 3600, "hold": (t >= 4 * 3600) & (t < t_off), "cool-down": t >= t_off + 600}


def judge_furnace(twin, run, meas, mode="closed", k=2.0, setpoint_only=False):
    """L3 for one run: share of samples inside the band, per signal and phase (pass = at least 95%)."""
    m = meas[run]
    o = furnace(twin, run, P_ext=m[:, 2] if mode == "open" else None)
    t = m[:, 0]
    r_tc = smooth(np.abs(np.gradient(m[:, 1], t)), 31)
    r_l = smooth(np.abs(np.gradient(m[:, 3], t)), 31)
    b_tc = k * u_temp(m[:, 1], r_tc, 10.0)
    b_l = k * u_temp(m[:, 3], r_l, 10.0)
    Pm, Po = movmean(m[:, 2]), movmean(o[:, 2])
    b_p = k * u_power(Pm)
    rows = []
    for ph, msk in phases(run, t).items():
        if setpoint_only and ph == "cool-down":
            continue
        sig = [("control TC", o[msk, 1] - m[msk, 1], b_tc[msk])]
        if not setpoint_only:
            sig.append(("load TC", o[msk, 3] - m[msk, 3], b_l[msk]))
            mm = msk & np.isfinite(Pm) & (t < RUNS[run][0])
            if mm.any():
                sig.append(("power", Po[mm] - Pm[mm], b_p[mm]))
        for name, err, band in sig:
            inside = float(np.mean(np.abs(err) <= band))
            rows.append((ph, name, inside, float(np.max(np.abs(err))), inside >= 0.95))
    return rows, o


def show_rows(title, rows):
    print(f"  {title}")
    for ph, name, inside, mx, ok in rows:
        unit = "kW" if name == "power" else "K"
        mxv = mx / 1e3 if name == "power" else mx
        print(f"    {ph:9s} {name:10s} {100 * inside:5.1f}% inside, worst {mxv:6.1f} {unit}  {'PASS' if ok else 'FAIL'}")
    print(f"    => L3 {'PASS' if all(r[4] for r in rows) else 'FAIL'}")


# ---------- a small Levenberg-Marquardt fitter on log-parameters ----------
def fit(names, base, meas_run, run, mask, iters=30):
    def resid(th):
        p = dict(base)
        p.update({n: float(np.exp(v)) for n, v in zip(names, th)})
        o = furnace(p, run, P_ext=meas_run[:, 2])            # open loop: drive with measured power
        return np.concatenate([o[mask, 1] - meas_run[mask, 1], o[mask, 3] - meas_run[mask, 3]])
    th = np.log([base[n] for n in names])
    r = resid(th)
    c = r @ r
    lam = 1e-2
    for _ in range(iters):
        J = np.empty((len(r), len(th)))
        for j in range(len(th)):
            d = np.zeros(len(th))
            d[j] = 1e-4
            J[:, j] = (resid(th + d) - r) / 1e-4
        F = J.T @ J
        while True:
            step = np.linalg.lstsq(F + lam * np.diag(np.diag(F)) + 1e-12 * np.eye(len(th)), -J.T @ r, rcond=None)[0]
            step = np.clip(step, -0.7, 0.7)
            r2 = resid(th + step)
            c2 = r2 @ r2 if np.all(np.isfinite(r2)) else np.inf
            if c2 < c:
                th, r, c = th + step, r2, c2
                lam = max(lam / 3, 1e-6)
                break
            lam *= 4
            if lam > 1e6:
                break
        if lam > 1e6 or np.max(np.abs(step)) < 1e-5:
            break
    p = dict(base)
    p.update({n: float(np.exp(v)) for n, v in zip(names, th)})
    cov = np.linalg.pinv(F) * c / (len(r) - len(th))
    sd = np.sqrt(np.diag(cov))
    return p, np.sqrt(c / len(r)), cov / np.outer(sd, sd)


def steady_loss(p):
    """W/K from chamber to room at steady state: lining in series, plus the door."""
    return 1.0 / (1 / p["Ggw"] + 1 / p["G12"] + 1 / p["G2a"]) + p["Gd"]


# ---------- quench probe ----------
R_PROBE, RHO, CP_PR, K_PR, T_OIL = 0.00625, 8470.0, 500.0, 20.0, 60.0
H_TRUE = np.array([[25, 220], [250, 280], [330, 570], [420, 1470], [480, 1630], [560, 900],
                   [645, 600], [705, 300], [900, 300]], float)     # synthetic oil, W/(m^2 K) vs surface T
KNOTS = np.array([100.0, 250, 350, 450, 550, 650, 750])            # the twin's own temperature grid
DTQ, NQ, TQ_END = 0.01, 12, 80.0


def probe(hfun):
    """Centre temperature every 0.1 s after immersion from 850 C."""
    dr = R_PROBE / NQ
    rf = np.arange(1, NQ + 1) * dr
    V = np.pi * (rf ** 2 - (rf - dr) ** 2)
    A_in = 2 * np.pi * rf[:-1] * K_PR / dr
    T = np.full(NQ, 850.0)
    out = []
    steps = int(round(TQ_END / DTQ))
    for i in range(steps + 1):
        if i % 10 == 0:
            out.append((i * DTQ, T[0]))
        q = np.zeros(NQ)
        c = A_in * (T[1:] - T[:-1])
        q[:-1] += c
        q[1:] -= c
        q[-1] -= 2 * np.pi * R_PROBE * hfun(T[-1]) * (T[-1] - T_OIL)
        T = T + DTQ * q / (RHO * CP_PR * V)
    return np.array(out)


def h_table(tab):
    return lambda Ts: float(np.interp(Ts, tab[:, 0], tab[:, 1]))


def h_knots(vals):
    return lambda Ts: float(np.interp(Ts, KNOTS, vals))


def probe_metrics(c):
    t, T = c[:, 0], c[:, 1]
    rate = -(T[10:] - T[:-10]) / (t[10:] - t[:-10])     # 1-s central difference
    Tm, tm = 0.5 * (T[10:] + T[:-10]), 0.5 * (t[10:] + t[:-10])
    i = int(np.argmax(rate))
    t400 = float(np.interp(400.0, T[::-1], t[::-1]))
    return dict(max_rate=float(rate[i]), T_at_max=float(Tm[i]), t400=t400, rate=rate, Tm=Tm, tm=tm)


def measure_probe():
    c = probe(h_table(H_TRUE))
    g = rng_mulberry(37)
    c[:, 1] += np.array([0.5 * g() for _ in range(len(c))])
    return c


def fit_h(meas, h0, kind):
    """Least squares on log h. kind='const' (one value) or 'knots' (seven values on KNOTS)."""
    def resid(th):
        f = (lambda Ts: float(np.exp(th[0]))) if kind == "const" else h_knots(np.exp(th))
        return probe(f)[:, 1] - meas[:, 1]
    th = np.log(np.atleast_1d(h0).astype(float))
    for _ in range(12):
        r = resid(th)
        J = np.empty((len(r), len(th)))
        for j in range(len(th)):
            d = np.zeros(len(th))
            d[j] = 1e-3
            J[:, j] = (resid(th + d) - r) / 1e-3
        step = np.linalg.lstsq(J.T @ J + 1e-3 * np.diag(np.diag(J.T @ J)), -J.T @ r, rcond=None)[0]
        th = th + np.clip(step, -0.5, 0.5)
        if np.max(np.abs(step)) < 1e-4:
            break
    return np.exp(th), float(np.sqrt(np.mean(resid(th) ** 2)))


def band_probe(meas, k=2.0, u_time=0.05):
    m = probe_metrics(meas)
    rate = np.interp(meas[:, 0], m["tm"], m["rate"])
    return k * u_temp(meas[:, 1], np.abs(rate), u_time)


def judge_probe(hfun, meas, k=2.0):
    c = probe(hfun)
    b = band_probe(meas, k)
    inside = float(np.mean(np.abs(c[:, 1] - meas[:, 1]) <= b))
    return inside, float(np.max(np.abs(c[:, 1] - meas[:, 1]))), probe_metrics(c)


def main():
    print("ALL DATA BELOW IS SYNTHETIC (made-up plant, load, probe and oil).\n")
    meas = {r: measure_furnace(r) for r in RUNS}
    mA, mB = meas["A"], meas["B"]
    iA = int(RUNS["A"][0] / DT) - 1

    print("Part 1 - the synthetic reference runs")
    for r, m in meas.items():
        i = int(RUNS[r][0] / DT) - 1
        j = int(np.argmax(m[:, 3] > 850))
        print(f"  run {r}: load {RUNS[r][2]:.0f} kg + 250 kg basket; load TC passes 850 C at {m[j, 0] / 60:.0f} min; "
              f"power just before switch-off {np.mean(m[i - 59:i + 1, 2]) / 1e3:.1f} kW; final control TC {m[-1, 1]:.0f} C")
    print(f"  true steady loss of the plant: {steady_loss(PLANT):.1f} W/K, so {steady_loss(PLANT) * 835 / 1e3:.1f} kW at 860 C")
    print(f"  backup-layer time constant Cw2/(G12+G2a) = {PLANT['Cw2'] / (PLANT['G12'] + PLANT['G2a']) / 3600:.1f} h")

    print("\nPart 2 - tolerance bands from measurement uncertainty (coverage factor k = 2)")
    for T, rate, lab in [(860, 0.0, "hold at 860 C"), (325, 5 / 60, "5 K/min ramp at 325 C"), (500, 47.0, "quench probe at 500 C, 47 K/s, 0.05 s timing")]:
        ut = 0.05 if rate > 1 else 10.0
        tol = max(1.1, 0.004 * T)
        print(f"  {lab}: sensor {tol / np.sqrt(3):.2f} K, noise 0.50 K, timing {rate * ut:.2f} K -> "
              f"u = {u_temp(T, rate, ut):.2f} K, band +/-{2 * u_temp(T, rate, ut):.1f} K")
    print(f"  power at 33 kW: u = {u_power(33e3) / 1e3:.2f} kW, band +/-{2 * u_power(33e3) / 1e3:.2f} kW")
    print(f"  ramp lag check: a 10 s timestamp offset on a 5 K/min ramp is {5 / 60 * 10:.2f} K")

    print("\nPart 3 - an input-uncertainty envelope (the perturbation idea), run B, closed loop")
    base_o = furnace(PLANT, "B")
    spread = [np.max(np.abs(furnace(dict(PLANT, mb=250.0 * d), "B", m_load=500.0 * d)[:, 3] - base_o[:, 3])) for d in (0.98, 1.02)]
    print(f"  load and basket mass +/-2% move the load TC by up to {max(spread):.1f} K during heat-up;"
          f" that spread is the input term you add to the band (in quadrature) if the mass is uncertain")

    print("\nPart 4 - fit the twin on the full commissioning run A (heat-up, 16 h hold, cool-down, load TC)")
    guess = dict(PLANT, Cg=2e5, Cw1=2e6, Cw2=2e6, Ggw=300.0, G12=50.0, G2a=50.0, krad=SIGMA * 4 * 0.4)
    names = ["Cg", "Cw1", "Cw2", "Ggw", "G12", "G2a", "krad"]
    mask = np.arange(len(mA)) % 6 == 0
    good, rms, corr = fit(names, guess, mA, "A", mask)
    print("  fitted: " + ", ".join(f"{n} {good[n]:.4g}" for n in names) + f"; residual RMS {rms:.3f} K")
    print("  truth : " + ", ".join(f"{n} {PLANT[n]:.4g}" for n in names))
    print(f"  steady loss of the fitted twin: {steady_loss(good):.1f} W/K = {steady_loss(good) * 835 / 1e3:.1f} kW")

    print("\nPart 5 - unknown lining: fit on the first 4 h only (heat-up), with Cw2 held at four values")
    hm = mask & (mA[:, 0] < 4 * 3600)
    prof = {}
    for cw2 in (1.2e6, 2.8e6, 6e6, 2e7):
        p, rms_h, _ = fit(["Cg", "Cw1", "Ggw", "G12", "G2a"], dict(good, Cw2=cw2), mA, "A", hm)
        prof[cw2] = p
        oA = furnace(p, "A")
        print(f"  Cw2 {cw2:8.3g}: G2a {p['G2a']:7.4g}, fit RMS {rms_h:.3f} K, steady loss {steady_loss(p):5.1f} W/K"
              f" = {steady_loss(p) * 835 / 1e3:4.1f} kW, power at 16 h {np.mean(oA[iA - 59:iA + 1, 2]) / 1e3:4.1f} kW")
    print(f"  measured power at 16 h: {np.mean(mA[iA - 59:iA + 1, 2]) / 1e3:.1f} kW")

    print("\nPart 6 - tuned until it matched: basket left out, load heat capacity multiplier fitted on run A")
    fud, rms_f, _ = fit(["cpx"], dict(good, mb=0.0, cpx=1.0), mA, "A", mask)
    print(f"  fitted cpx = {fud['cpx']:.3f} (residual RMS {rms_f:.3f} K); it has absorbed the basket:"
          f" (1000 x {fud['cpx']:.3f}) = {1000 * fud['cpx']:.0f} kg-equivalent vs 1000 + 250")
    print(f"  on run B it becomes {500 * fud['cpx']:.0f} kg-equivalent vs the real 500 + 250 = 750")

    # the page uses these fits rounded to 4 significant figures; do the same so the numbers match
    r4 = lambda p: {k: (float(f"{v:.4g}") if isinstance(v, float) else v) for k, v in p.items()}
    good, heat_only_raw, fud = r4(good), r4(prof[2.8e6]), r4(fud)
    drawing = dict(good, Cw2=1.2e6)
    better_ins = dict(good, G2a=30.0)
    heat_only = dict(good, **{n: heat_only_raw[n] for n in ("Cg", "Cw1", "Ggw", "G12", "G2a")}, Cw2=2.8e6)
    twins = {"drawing lining": drawing, "insulation assumed better": better_ins,
             "heat-up only fit": heat_only, "basket left out, cp tuned": fud, "fitted, basket weighed": good}

    print("\nPart 7 - the ladder, L3, for each furnace preset on the page")
    cases = [("1 drawing lining, set-point tracking only", drawing, "B", "closed", True),
             ("2 drawing lining, every signal", drawing, "B", "closed", False),
             ("3 insulation assumed better, closed loop", better_ins, "A", "closed", False),
             ("4 insulation assumed better, open loop", better_ins, "A", "open", False),
             ("5 heat-up only fit", heat_only, "A", "closed", False),
             ("6a basket left out, cp tuned: run A", fud, "A", "closed", False),
             ("6b basket left out, cp tuned: run B", fud, "B", "closed", False),
             ("7a fitted, basket weighed: run A", good, "A", "closed", False),
             ("7b fitted, basket weighed: run B", good, "B", "closed", False)]
    for title, tw, run, mode, spo in cases:
        rows, _ = judge_furnace(tw, run, meas, mode, setpoint_only=spo)
        show_rows(f"{title} (run {run}, {mode} loop)", rows)

    print("\nPart 8 - L4, the hard-physics checks (separate from the bands)")
    def cool_time(o, run):
        t_off = RUNS[run][0]
        i = int(np.argmax((o[:, 0] >= t_off) & (o[:, 1] < 700.0)))     # first sample below 700 C
        f = (o[i - 1, 1] - 700.0) / (o[i - 1, 1] - o[i, 1])
        return float(o[i - 1, 0] + f * DT - t_off) / 60
    def energy6(o):
        return float(np.sum(o[: int(6 * 3600 / DT), 2]) * DT / 3.6e6)
    PmA = np.mean(mA[iA - 59:iA + 1, 2])
    ctm = cool_time(mA, "A")
    dEm = energy6(mA) - energy6(mB)
    print(f"  measured: power at 16 h {PmA / 1e3:.2f} kW; 860->700 C after switch-off {ctm:.1f} min;"
          f" energy in first 6 h A {energy6(mA):.1f} kWh, B {energy6(mB):.1f} kWh, difference {dEm:.1f} kWh")
    dE_ideal = 500 * (460 * 835 + 0.1 * (860 ** 2 - 25 ** 2)) / 3.6e6
    print(f"  heating 500 kg of steel 25->860 C stores {dE_ideal:.1f} kWh (the basket cancels in the difference)")
    tolP = 2 * u_power(PmA)
    k700 = (mA[:, 0] >= RUNS["A"][0]) & (np.abs(mA[:, 1] - 700) < 20)
    rate700 = abs(np.polyfit(mA[k700, 0] / 60, mA[k700, 1], 1)[0])
    tolT = 2 * u_temp(700.0, 0.0, 0.0) / rate700
    tolE = 2 * np.hypot(0.01 / np.sqrt(3) * dEm, 0.005 * dE_ideal)
    print(f"  tolerances: power +/-{tolP / 1e3:.2f} kW (meter); cool-down +/-{tolT:.1f} min (the +/-{2 * u_temp(700.0, 0.0, 0.0):.1f} K band at 700 C"
          f" divided by the measured {rate700:.2f} K/min); energy difference +/-{tolE:.2f} kWh (same meter, so only its 1% gain"
          f" error scales the difference and its offset cancels, plus 0.5% on the weighed load)")
    for name, tw in twins.items():
        print(f"  {name:28s} steady loss {steady_loss(tw):5.1f} W/K = {steady_loss(tw) * 835 / 1e3:4.1f} kW at 860 C (plant: 30.0 kW)")
    for name, tw in twins.items():
        oA, oB = furnace(tw, "A"), furnace(tw, "B")
        P16 = np.mean(oA[iA - 59:iA + 1, 2])
        ct = cool_time(oA, "A")
        dE = energy6(oA) - energy6(oB)
        print(f"  {name:28s} power at 16 h {P16 / 1e3:5.2f} kW [{'ok' if abs(P16 - PmA) <= tolP else 'FAIL'}], "
              f"cool-down {ct:6.1f} min [{'ok' if abs(ct - ctm) <= tolT else 'FAIL'}], "
              f"energy difference {dE:5.1f} kWh [{'ok' if abs(dE - dEm) <= tolE else 'FAIL'}]")

    print("\nPart 9 - quench: test heat-transfer coefficients against a probe cooling curve")
    mq = measure_probe()
    mm = probe_metrics(mq)
    print(f"  measured probe: max cooling rate {mm['max_rate']:.1f} K/s at {mm['T_at_max']:.0f} C; 400 C at {mm['t400']:.1f} s")
    lumped = RHO * CP_PR * (R_PROBE / 2) * mm["max_rate"] / (mm["T_at_max"] - T_OIL)
    print(f"  lumped estimate at the peak: h = rho c (R/2) rate / (T - T_oil) = {lumped:.0f} W/m2K; "
          f"Biot h R / k = {lumped * R_PROBE / K_PR:.2f} (not small, so the centre lags the surface)")
    hc_fit, rms_c = fit_h(mq, [800.0], "const")
    hk_fit, rms_k = fit_h(mq, np.full(7, 800.0), "knots")
    print(f"  constant h fitted to the whole curve: {hc_fit[0]:.0f} W/m2K, RMS {rms_c:.1f} K")
    print("  h(T) on the twin's knots " + ", ".join(f"{int(T)} C: {v:.0f}" for T, v in zip(KNOTS, hk_fit)) + f"; RMS {rms_k:.2f} K")
    for name, f in [("constant h", lambda Ts: float(hc_fit[0])), ("h(T) curve", h_knots(hk_fit))]:
        inside, mx, met = judge_probe(f, mq)
        ok = abs(met["max_rate"] - mm["max_rate"]) <= 3 and abs(met["T_at_max"] - mm["T_at_max"]) <= 15 and abs(met["t400"] - mm["t400"]) <= 1
        print(f"  {name:10s}: {100 * inside:5.1f}% of the curve inside the band (worst {mx:.1f} K) [{'PASS' if inside >= 0.95 else 'FAIL'}]; "
              f"max rate {met['max_rate']:.1f} K/s at {met['T_at_max']:.0f} C, 400 C at {met['t400']:.1f} s [{'ok' if ok else 'FAIL'}]")

    print("\nConstants for the page's JavaScript (4 significant figures):")
    print("  GOOD = {" + ", ".join(f"{n}: {good[n]:.4g}" for n in names) + "}")
    print("  HEAT_ONLY = {" + ", ".join(f"{n}: {heat_only[n]:.4g}" for n in ['Cg', 'Cw1', 'Ggw', 'G12', 'G2a']) + "}")
    print(f"  CPX = {fud['cpx']:.4g}; H_CONST = {hc_fit[0]:.4g}; H_KNOTS = [" + ", ".join(f"{v:.4g}" for v in hk_fit) + "]")


if __name__ == "__main__":
    main()
