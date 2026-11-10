"""
A furnace digital twin, built and tested: physics, measurement, identification, estimation, decision.

EDUCATIONAL MODEL ONLY. The furnace, load and all numbers are illustrative assumptions.
Nothing here is a process specification, a pyrometry procedure or a control design.

Five-node model of a batch furnace with one load (temperatures in kelvin):
  Tg  chamber node: heating elements, gas and inner hot face (small heat capacity Cg)
  Tw  lining node: the refractory mass behind the hot face (large Cw, unknown in practice)
  Ta  exposed part of the load: sees the chamber directly
  Tb  shadowed part of the load (the cold spot): mostly heated by its neighbours
  Ttc control thermocouple reading: first-order lag of Tg with time constant tau_tc
Heat flows (W):
  P                         electrical power into the chamber node (measured)
  Gw (Tg - Tw)              chamber into lining
  Gl (Tw - Tamb)            lining out to ambient
  Gd (Tg - Tamb)            door and seal leakage
  ka (Tg^4 - Ta^4) + ha (Tg - Ta)    radiation (and a little convection) to the exposed load
  kb (Tg^4 - Tb^4)                   weak direct radiation to the shadowed load
  kab (Ta^4 - Tb^4) + Gab (Ta - Tb)  exposed load to shadowed load
Radiation coefficients k = sigma * A * F_eff, where F_eff lumps view factor and emissivities into one
grey-body exchange factor per path. That lumping is an assumption, and it changes with the loading pattern.
Needs Python 3.9+ and numpy. Runs in well under a minute.
"""
import numpy as np

SIGMA = 5.670374419e-8      # W/(m^2 K^4), Stefan-Boltzmann constant (CODATA)
TAMB = 298.15               # K
DT = 10.0                   # s, integration step

TRUE = dict(Cg=2.0e5, Cw=4.0e6, ma=500.0, mb=500.0, Gw=60.0, Gl=60.0, Gd=8.0,
            ka=SIGMA * 4.0 * 0.5, ha=20.0, kb=SIGMA * 0.6 * 0.3, kab=SIGMA * 3.0 * 0.3, Gab=100.0,
            tau_tc=60.0, Pmax=250e3)


def cp_steel(T):
    """Illustrative heat capacity of steel, J/(kg K): rises with temperature (the real curve has a peak
    near the Curie temperature that this straight line ignores)."""
    return np.minimum(460.0 + 0.30 * (T - TAMB), 700.0)


def deriv(x, P, p):
    Tg, Tw, Ta, Tb, Ttc = x
    q_w = p["Gw"] * (Tg - Tw)
    q_l = p["Gl"] * (Tw - TAMB)
    q_d = p["Gd"] * (Tg - TAMB)
    q_a = p["ka"] * (Tg ** 4 - Ta ** 4) + p["ha"] * (Tg - Ta)
    q_b = p["kb"] * (Tg ** 4 - Tb ** 4)
    q_ab = p["kab"] * (Ta ** 4 - Tb ** 4) + p["Gab"] * (Ta - Tb)
    return np.array([
        (P - q_w - q_d - q_a - q_b) / p["Cg"],
        (q_w - q_l) / p["Cw"],
        (q_a - q_ab) / (p["ma"] * cp_steel(Ta)),
        (q_b + q_ab) / (p["mb"] * cp_steel(Tb)),
        (Tg - Ttc) / p["tau_tc"],
    ])


def step(x, P, p):
    return x + DT * deriv(x, P, p)


# The "real" furnace used to generate data is deliberately richer than the twin:
# a three-layer lining and a load heat capacity that rises with temperature.
# So the twin's lumped parameters are effective values, not physical truths.
PLANT = dict(Cg=2.0e5, C1=1.0e6, C2=1.5e6, C3=1.5e6, G1=180.0, G2=120.0, G3=120.0, G4=90.0, Gd=8.0,
             ma=500.0, mb=500.0, ka=SIGMA * 4.0 * 0.5, ha=20.0, kb=SIGMA * 0.6 * 0.3, kab=SIGMA * 3.0 * 0.3,
             Gab=100.0, tau_tc=60.0, Pmax=250e3)


def plant_deriv(x, P, p):
    Tg, T1, T2, T3, Ta, Tb, Ttc = x
    q1 = p["G1"] * (Tg - T1); q2 = p["G2"] * (T1 - T2); q3 = p["G3"] * (T2 - T3); q4 = p["G4"] * (T3 - TAMB)
    q_d = p["Gd"] * (Tg - TAMB)
    q_a = p["ka"] * (Tg ** 4 - Ta ** 4) + p["ha"] * (Tg - Ta)
    q_b = p["kb"] * (Tg ** 4 - Tb ** 4)
    q_ab = p["kab"] * (Ta ** 4 - Tb ** 4) + p["Gab"] * (Ta - Tb)
    return np.array([(P - q1 - q_d - q_a - q_b) / p["Cg"], (q1 - q2) / p["C1"], (q2 - q3) / p["C2"],
                     (q3 - q4) / p["C3"], (q_a - q_ab) / (p["ma"] * cp_steel(Ta)),
                     (q_b + q_ab) / (p["mb"] * cp_steel(Tb)), (Tg - Ttc) / p["tau_tc"]])


def plant_step(x, P, p):
    return x + DT * plant_deriv(x, P, p)


def plant_steady_empty(p, Tsp):
    G = [p["G1"], p["G2"], p["G3"], p["G4"]]
    q = (Tsp - TAMB) / sum(1 / g for g in G)
    T1 = Tsp - q / G[0]; T2 = T1 - q / G[1]; T3 = T2 - q / G[2]
    return [T1, T2, T3], q + p["Gd"] * (Tsp - TAMB)


class Gauss:
    """Seeded normal noise from mulberry32 + Box-Muller, the same generator the lesson page uses,
    so production runs here and on the page see identical noise."""
    def __init__(self, seed):
        self.a = seed & 0xFFFFFFFF; self.spare = None

    def _u(self):
        self.a = (self.a + 0x6D2B79F5) & 0xFFFFFFFF
        t = self.a
        t = ((t ^ (t >> 15)) * (t | 1)) & 0xFFFFFFFF
        t ^= (t + (((t ^ (t >> 7)) * (t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0

    def normal(self, sd=1.0):
        if self.spare is not None:
            v, self.spare = self.spare, None
            return v * sd
        u1, u2 = max(self._u(), 1e-12), self._u()
        r = np.sqrt(-2.0 * np.log(u1))
        self.spare = r * np.sin(2 * np.pi * u2)
        return r * np.cos(2 * np.pi * u2) * sd


def sig4(p):
    """Round fitted parameters to 4 significant figures, as you would record them."""
    return {k: float(f"{v:.4g}") if isinstance(v, float) else v for k, v in p.items()}


class PI:
    def __init__(self, Kp=10e3, Ti=600.0, Pmax=250e3):
        self.Kp, self.Ti, self.Pmax, self.I = Kp, Ti, Pmax, 0.0

    def __call__(self, sp, meas):
        e = sp - meas
        u = self.Kp * e + self.I
        P = min(max(u, 0.0), self.Pmax)
        if P == u or (P == self.Pmax and e < 0) or (P == 0.0 and e > 0):   # conditional integration
            self.I += self.Kp * e * DT / self.Ti
        return P


def run(stepf, p, sp_fn, x0, n, power_off_after=None):
    """Closed-loop run on the control thermocouple (last state). Returns time (s), states (K), power (W)."""
    ctl = PI(Pmax=p["Pmax"])
    X = np.empty((n, len(x0))); U = np.empty(n)
    x = np.array(x0, float)
    for k in range(n):
        X[k] = x
        off = power_off_after is not None and k * DT >= power_off_after
        P = 0.0 if off else ctl(sp_fn(k * DT), x[-1])
        U[k] = P
        x = stepf(x, P, p)
    return np.arange(n) * DT, X, U


def replay(p, U, x0):
    """Open-loop twin prediction for a recorded power sequence."""
    X = np.empty((len(U), 5)); x = np.array(x0, float)
    for k, P in enumerate(U):
        X[k] = x; x = step(x, P, p)
    return X


def steady_empty(p, Tsp):
    Tw = (p["Gw"] * Tsp + p["Gl"] * TAMB) / (p["Gw"] + p["Gl"])
    return Tw, p["Gw"] * (Tsp - Tw) + p["Gd"] * (Tsp - TAMB)


C = lambda T: T - 273.15
K = lambda t: t + 273.15
FIT = ["Cw", "Gw", "Gl", "ka", "Gab", "tau_tc"]


def with_theta(base, th, names=None):
    q = dict(base)
    for name, v in zip(names or FIT, th):
        q[name] = float(np.exp(v))
    return q


def outputs(p, U, x0, sensors):
    X = replay(p, U, x0)
    cols = {"tc": X[:, 4], "a": X[:, 2], "b": X[:, 3]}
    return np.concatenate([cols[s] for s in sensors])


def jac(p, U, x0, sensors, names=None):
    names = names or FIT
    th = np.log([p[n] for n in names]); cols = []
    for i in range(len(names)):
        h = 1e-3; tp, tm = th.copy(), th.copy(); tp[i] += h; tm[i] -= h
        cols.append((outputs(with_theta(p, tp, names), U, x0, sensors) - outputs(with_theta(p, tm, names), U, x0, sensors)) / (2 * h))
    return np.array(cols).T


def se_corr(S, sig):
    F = S.T @ S / sig ** 2
    cov = np.linalg.pinv(F)
    se = np.sqrt(np.abs(np.diag(cov)))
    return se, cov / np.outer(se, se), np.linalg.cond(F)


def fit(p0, U, x0, y, sensors, iters=40, names=None):
    """Levenberg-Marquardt on log-parameters: a damped Gauss-Newton that only accepts steps that lower the cost."""
    def cost(th):
        with np.errstate(all="ignore"):
            r = y - outputs(with_theta(p0, th, names), U, x0, sensors)
        return (np.inf, r) if not np.all(np.isfinite(r)) else (r @ r, r)
    names = names or FIT
    th = np.log([p0[n] for n in names]); lam = 1e-2
    c, r = cost(th); its = 0
    for its in range(1, iters + 1):
        S = jac(with_theta(p0, th, names), U, x0, sensors, names)
        A = S.T @ S; g = S.T @ r
        improved = False
        while lam < 1e8:
            d = np.linalg.lstsq(A + lam * np.diag(np.diag(A)) + 1e-12 * np.trace(A) * np.eye(len(g)), g, rcond=None)[0]
            c2, r2 = cost(th + d)
            if c2 < c:
                th, c, r, lam, improved = th + d, c2, r2, max(lam / 3, 1e-6), True
                break
            lam *= 4
        if not improved or np.max(np.abs(d)) < 1e-5:
            break
    q = with_theta(p0, th, names)
    return q, np.sqrt(c / len(y)), its


TWIN0 = dict(Cg=2.0e5, Cw=4.0e6, ma=500.0, mb=500.0, Gw=60.0, Gl=60.0, Gd=8.0, ka=SIGMA * 4.0 * 0.5, ha=20.0,
             kb=SIGMA * 0.6 * 0.3, kab=SIGMA * 3.0 * 0.3, Gab=100.0, tau_tc=60.0, Pmax=250e3)


def production(plant, twin, hours=6.0, augment=False, seed=11, Gd_step=None, qGd=1e-2):
    """Preheated furnace at 860 C, cold charge at t = 0, PI on the noisy control thermocouple.
    The twin runs an EKF on the same thermocouple reading and the measured power."""
    Tsp = K(860.0)
    n = int(hours * 3600 / DT)
    Tws, P0 = plant_steady_empty(plant, Tsp)
    x = np.array([Tsp - 60.0] + Tws + [TAMB, TAMB, Tsp - 30.0])      # door opened: chamber and TC dropped
    ctl = PI(Pmax=plant["Pmax"]); ctl.I = P0
    Tw0, _ = steady_empty(twin, Tsp)
    xe = np.array([Tsp - 60.0, Tw0, TAMB, TAMB, Tsp - 30.0] + ([twin["Gd"]] if augment else []))
    nx = len(xe)
    Pe = np.diag([25.0, 100.0, 100.0, 100.0, 4.0] + ([4.0] if augment else []))
    Q = np.diag([0.05, 0.001, 0.01, 0.01, 0.01] + ([qGd] if augment else []))
    R = 1.0
    rng = Gauss(seed)
    H = np.zeros(nx); H[4] = 1.0
    o = {k: np.empty(n) for k in ("t", "Tb", "Ta", "Tbh", "sd", "Ttc", "ym", "innov", "Gd", "P")}
    for k in range(n):
        tk = k * DT
        pl = plant if (Gd_step is None or tk < Gd_step[0]) else dict(plant, Gd=Gd_step[1])
        ym = x[-1] + rng.normal(1.0)
        P = ctl(Tsp, ym)
        S_ = H @ Pe @ H + R; Kk = Pe @ H / S_
        innov = ym - xe[4]
        xe = xe + Kk * innov
        Pe = (np.eye(nx) - np.outer(Kk, H)) @ Pe
        for key, v in (("t", tk), ("Tb", x[5]), ("Ta", x[4]), ("ym", ym), ("Tbh", xe[3]), ("sd", np.sqrt(Pe[3, 3])), ("Ttc", x[-1]),
                       ("innov", innov), ("Gd", xe[5] if augment else twin["Gd"]), ("P", P)):
            o[key][k] = v
        def fm(z):
            mm = dict(twin, Gd=z[5]) if augment else twin
            return np.concatenate([step(z[:5], P, mm), z[5:]])
        f0 = fm(xe); F_ = np.empty((nx, nx))
        for j in range(nx):
            dz = np.zeros(nx); hj = 1e-3 * max(1.0, abs(xe[j])); dz[j] = hj
            F_[:, j] = (fm(xe + dz) - f0) / hj
        xe = f0
        Pe = F_ @ Pe @ F_.T + Q
        x = plant_step(x, P, pl)
    return o


def first_hold(t, sig, need, hold=1800.0):
    run_ = 0.0
    for i in range(len(t)):
        run_ = run_ + DT if sig[i] >= need else 0.0
        if run_ >= hold:
            return t[i]
    return np.nan


if __name__ == "__main__":
    print("PART 1 · Units: radiation only works in kelvin")
    k_a = TWIN0["ka"]
    qK = k_a * (K(860.0) ** 4 - K(600.0) ** 4); qC = k_a * (860.0 ** 4 - 600.0 ** 4)
    print(f"  k = sigma x 4 m^2 x 0.5 = {k_a:.3e} W/K^4. Chamber 860 C, load 600 C: {qK/1e3:.1f} kW in kelvin, {qC/1e3:.1f} kW if Celsius is used by mistake")
    print(f"  linearised radiation conductance 4 k T^3 at 860 C = {4*k_a*K(860.0)**3:.0f} W/K, against {TWIN0['ha']:.0f} W/K of convection")

    print("\nPART 2 · Commissioning run on the 'real' furnace: cold start, 5 K/min ramp to 860 C, hold, power off at 7 h")
    n = int(10 * 3600 / DT)
    ramp = lambda t: min(TAMB + 5.0 / 60.0 * t, K(860.0))
    xp0 = [TAMB] * 7
    t, X, U = run(plant_step, PLANT, ramp, xp0, n, power_off_after=7 * 3600)
    k1 = int(1.5 * 3600 / DT)
    print(f"  at 1.5 h: chamber {C(X[k1,0]):.1f} C, thermocouple {C(X[k1,-1]):.1f} C, lag {X[k1,0]-X[k1,-1]:.2f} K; steady-ramp first-order result rate x tau = {5/60*60:.2f} K")
    q = dict(PLANT, tau_tc=180.0); _, Xq, _ = run(plant_step, q, ramp, xp0, k1 + 1)
    print(f"  same with tau_tc = 180 s: lag {Xq[k1,0]-Xq[k1,-1]:.2f} K (rate x tau = 15.00 K)")
    print(f"  peak power {U.max()/1e3:.0f} kW (limit {PLANT['Pmax']/1e3:.0f} kW); power at end of hold {U[int(7*3600/DT)-1]/1e3:.1f} kW")
    kh = int(3.5 * 3600 / DT)
    print(f"  at 3.5 h: exposed load {C(X[kh,4]):.0f} C, shadowed load {C(X[kh,5]):.0f} C, lining layers {C(X[kh,1]):.0f}/{C(X[kh,2]):.0f}/{C(X[kh,3]):.0f} C")

    print("\nPART 3 · Which twin parameters can this experiment identify? (local Fisher analysis on the twin, 1 K noise,")
    print("         one sample per minute treated as independent; real errors are correlated, so read these as rankings)")
    x0 = [TAMB] * 5
    stride = int(60 / DT)
    segs = {"hold only (3-7 h)": (t >= 3 * 3600) & (t < 7 * 3600), "heat-up + hold (0-7 h)": t < 7 * 3600,
            "cool-down only (7-10 h)": t >= 7 * 3600, "whole run (0-10 h)": t >= 0}
    for sens in (["tc"], ["tc", "a", "b"]):
        S_all = jac(TWIN0, U, x0, sens)
        print(f"  sensors {'+'.join(sens)}: relative standard error per parameter; corr(Gw, Gl); corr(Cw, Gl)")
        for name, m in segs.items():
            sel = np.zeros(len(t), bool); sel[::stride] = True; sel &= m
            S = S_all[np.concatenate([sel] * len(sens))]
            se, corr, cond = se_corr(S, 1.0)
            ses = " ".join((f"{nm} {100*v:6.1f}%" if v < 9.99 else f"{nm}  >999%") for nm, v in zip(FIT, se))
            print(f"    {name:<24s} {ses} | {corr[1,2]:+.2f} | {corr[0,2]:+.2f}")

    print("\nPART 4 · Batch fits of the five-node twin to the richer furnace's data (1 K sensor noise)")
    rng = np.random.default_rng(7)
    ytc = X[:, -1] + rng.normal(0, 1.0, n); ya = X[:, 4] + rng.normal(0, 1.0, n); yb = X[:, 5] + rng.normal(0, 1.0, n)
    start = dict(TWIN0, Cw=2.0e6, Gw=100.0, Gl=40.0, ka=TWIN0["ka"] * 0.7, Gab=200.0, tau_tc=120.0)
    FITS = {}
    for label, sens, y in (("thermocouple only", ["tc"], ytc), ("thermocouple + two load thermocouples", ["tc", "a", "b"], np.concatenate([ytc, ya, yb]))):
        qf, rms, its = fit(start, U, x0, y, sens)
        FITS[label] = qf = sig4(qf)
        Xf = replay(qf, U, x0)
        print(f"  {label}: {its} iterations, residual RMS {rms:.2f} K (sensor noise 1.00 K)")
        print("    fitted (4 s.f.) " + " · ".join(f"{nm} {qf[nm]:.4g}" for nm in FIT))
        print(f"    predicted at 3.5 h: shadowed load {C(Xf[kh,3]):.0f} C (real {C(X[kh,5]):.0f} C); series loss 1/(1/Gw+1/Gl) = {1/(1/qf['Gw']+1/qf['Gl']):.1f} W/K (real lining 30.0)")

    print("\nPART 5 · Production: preheated, cold 1000 kg charge at t = 0, decide when the cold spot has had 30 min at >= 850 C")
    print("         fixed rule (from a load-thermocouple trial on the nominal family): end soak at 150 min after charge")
    dense = dict(PLANT, Gab=30.0, kab=SIGMA * 3.0 * 0.15, kb=SIGMA * 0.2 * 0.3, mb=750.0)
    good = FITS["thermocouple + two load thermocouples"]
    # load trial on the new family: one production run with two load thermocouples, lining kept from commissioning
    trial = production(dense, dict(good, mb=750.0), seed=5)
    Tws_t, _ = steady_empty(good, K(860.0))
    xt0 = [K(860.0) - 60.0, Tws_t, TAMB, TAMB, K(860.0) - 30.0]
    rt = np.random.default_rng(9)
    yt = np.concatenate([trial["ym"], trial["Ta"] + rt.normal(0, 1, len(trial["t"])), trial["Tb"] + rt.normal(0, 1, len(trial["t"]))])
    LOAD = ["ka", "kab", "Gab", "Gw", "Gl"]
    dense_twin, rms_t, its_t = fit(dict(good, mb=750.0), trial["P"], xt0, yt, ["tc", "a", "b"], names=LOAD)
    dense_twin = sig4(dense_twin)
    St = jac(dense_twin, trial["P"], xt0, ["tc", "a", "b"], LOAD)[::6]
    se_t, corr_t, _ = se_corr(St, rms_t)
    print("  load trial on the denser family (load paths and lining losses refitted on this preheated run): residual RMS %.2f K" % rms_t)
    print("    load paths: " + " · ".join(f"{nm} {dense_twin[nm]/dense[nm]:.2f} x real" for nm in ("ka", "kab", "Gab"))
          + f" · lining Gw {dense_twin['Gw']:.1f}, Gl {dense_twin['Gl']:.1f} W/K (series {1/(1/dense_twin['Gw']+1/dense_twin['Gl']):.1f}; real 30.0)"
          + f" · corr(kab, Gab) {corr_t[1,2]:+.2f}")
    print("    fitted (4 s.f.) " + " · ".join(f"{nm} {dense_twin[nm]:.4g}" for nm in LOAD))
    light = dict(PLANT, ma=250.0, mb=250.0)
    good_hot = dict(good, Gw=dense_twin["Gw"], Gl=dense_twin["Gl"])
    cases = [
        ("twin = hand-set nominal parameters", PLANT, TWIN0, {}),
        ("twin with a wrong lining (Cw x0.5, Gw x0.6, Gl x1.5)", PLANT, dict(TWIN0, Cw=2e6, Gw=36.0, Gl=90.0), {}),
        ("twin fitted on thermocouple only", PLANT, FITS["thermocouple only"], {}),
        ("twin fitted with load thermocouples", PLANT, good, {}),
        ("half-mass charge, twin told the mass", light, dict(good, ma=250.0, mb=250.0), {}),
        ("denser new part family, twin from the old family", dense, good, {}),
        ("denser family, twin re-identified on a trial", dense, dense_twin, {}),
        ("door seal wear (Gd 8 -> 24 W/K at 1 h), plain EKF", PLANT, good, {"Gd_step": (3600.0, 24.0)}),
        ("door seal wear, Gd as an extra EKF state, lining from the cold-start fit", PLANT, good, {"Gd_step": (3600.0, 24.0), "augment": True}),
        ("door seal wear, Gd as an extra EKF state, lining losses refitted hot", PLANT, good_hot, {"Gd_step": (3600.0, 24.0), "augment": True}),
    ]
    need = K(850.0)
    for name, plant, twin, kw in cases:
        o = production(plant, twin, **kw)
        true_end = first_hold(o["t"], o["Tb"], need)
        twin_end = first_hold(o["t"], o["Tbh"] - 2 * o["sd"], need)
        e = o["Tbh"] - o["Tb"]; late = o["t"] >= 2 * 3600
        line = (f"  {name}:\n    truly done {true_end/60:6.1f} min · rule 150.0 min ({'UNDER' if 150*60 < true_end else 'over'}-soak {abs(150 - true_end/60):5.1f} min)"
                f" · twin says {twin_end/60:6.1f} min ({'UNDER' if twin_end < true_end else 'over'} by {abs(twin_end-true_end)/60:5.1f} min)\n"
                f"    cold-spot error at 1 h {e[int(3600/DT)]:+7.1f} K · max |error| after 2 h {np.max(np.abs(e[late])):6.1f} K"
                f" · innovation RMS after 2 h {np.sqrt(np.mean(o['innov'][late]**2)):.2f} K")
        if kw.get("augment"):
            line += f" · estimated Gd at 6 h {o['Gd'][-1]:.1f} W/K"
        print(line)
