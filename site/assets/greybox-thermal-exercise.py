"""Grey-box thermal modelling practice set (numpy only).

A synthetic batch furnace: gas/elements node, wall node, and a steel load that is
either one lumped node or a slab resolved with 11 conduction nodes.
Every number here is made up for teaching. Run: python3 greybox-thermal-exercise.py
"""
import numpy as np

SIGMA = 5.670e-8
RHO, CP, K = 7850.0, 650.0, 28.0          # steel, average over the heat-up
T_AMB = 30.0

def h_rad(t_hot_c, t_cold_c, eps):
    """Exact linearised radiation coefficient between two surfaces, W/m2K."""
    a, b = t_hot_c + 273.15, t_cold_c + 273.15
    return eps * SIGMA * (a * a + b * b) * (a + b)

def biot(half_thick_m, t_c, eps, h_conv=20.0):
    h = h_conv + 4 * eps * SIGMA * (t_c + 273.15) ** 3
    return h * half_thick_m / K, h

# ---------------------------------------------------------------- furnace
BASE = dict(C_g=2.0e5, C_w=3.0e6, UA_w=400.0, UA_amb=60.0, eta=0.85, eps=0.7, h_c=20.0,
            P_max=150e3, m_L=1000.0, L=0.025, T_sp=900.0, hours=8.0, dt=10.0)

def thomas(a, b, c, d):
    n = len(d); cp = np.zeros(n); dp = np.zeros(n)
    cp[0] = c[0] / b[0]; dp[0] = d[0] / b[0]
    for i in range(1, n):
        m = b[i] - a[i] * cp[i - 1]
        cp[i] = c[i] / m if i < n - 1 else 0.0
        dp[i] = (d[i] - a[i] * dp[i - 1]) / m
    x = np.zeros(n); x[-1] = dp[-1]
    for i in range(n - 2, -1, -1):
        x[i] = dp[i] - cp[i] * x[i + 1]
    return x

def simulate(p=None, nodes=11, power=None, lumped=False, port=0.0, resid=None):
    """Fixed-step simulation. Furnace nodes explicit, load conduction implicit (backward Euler).
    power: optional logged P(t) array to replay instead of the PI controller."""
    q = dict(BASE); q.update(p or {})
    dt, n_steps = q["dt"], int(q["hours"] * 3600 / q["dt"])
    A = q["m_L"] / (RHO * q["L"])            # face area of a slab of half-thickness L (both faces)
    C_L = q["m_L"] * CP
    Tg = Tw = T_AMB
    if q.get("preheated"):
        Tg = q["T_sp"]; Tw = T_AMB + (Tg - T_AMB) * q["UA_w"] / (q["UA_w"] + q["UA_amb"])
    TL = np.full(1 if lumped else nodes, T_AMB)
    dx = q["L"] / (nodes - 1)
    integ, out = 0.0, {k: np.zeros(n_steps) for k in ("t", "Tg", "Tw", "Ts", "Tc", "P", "Tmean")}
    for k in range(n_steps):
        if power is None:
            e = q["T_sp"] - Tg
            u = 3000.0 * e + integ
            P = min(q["P_max"], max(0.0, u))
            if 0.0 < u < q["P_max"] or (u >= q["P_max"] and e < 0) or (u <= 0 and e > 0):
                integ += 3000.0 / 600.0 * e * dt
        else:
            P = power[k]
        Ts = TL[0]
        h = q["h_c"] + h_rad(Tg, Ts, q["eps"])
        Q_load = h * A * (Tg - Ts)
        Q_port = port * SIGMA * ((Tg + 273.15) ** 4 - (T_AMB + 273.15) ** 4)   # unmodelled sight-port loss
        dTg = (q["eta"] * P - Q_load - q["UA_w"] * (Tg - Tw) - Q_port) / q["C_g"]
        if resid is not None:
            dTg += resid(Tg, P, dTg)
        dTw = (q["UA_w"] * (Tg - Tw) - q["UA_amb"] * (Tw - T_AMB)) / q["C_w"]
        if lumped:
            TL = TL + dt * Q_load / C_L
        else:
            # slab, node 0 = surface, node n-1 = centre (symmetry). Robin BC with h frozen this step.
            r = K * dt / (RHO * CP * dx * dx)
            n = nodes; a = np.zeros(n); b = np.zeros(n); c = np.zeros(n); d = TL.copy()
            b[0] = 1 + 2 * r + 2 * r * h * dx / K; c[0] = -2 * r; d[0] += 2 * r * h * dx / K * Tg
            for i in range(1, n - 1):
                a[i] = -r; b[i] = 1 + 2 * r; c[i] = -r
            a[-1] = -2 * r; b[-1] = 1 + 2 * r
            TL = thomas(a, b, c, d)
        Tg, Tw = Tg + dt * dTg, Tw + dt * dTw
        o = out; o["t"][k] = (k + 1) * dt / 3600; o["Tg"][k] = Tg; o["Tw"][k] = Tw; o["Ts"][k] = TL[0]; o["Tc"][k] = TL[-1]; o["P"][k] = P
        o["Tmean"][k] = TL.mean() if lumped else np.trapezoid(TL, dx=dx) / q["L"]
    return out

def time_to(out, key, level):
    idx = np.nonzero(out[key] >= level)[0]
    return out["t"][idx[0]] if len(idx) else np.nan

def sensitivities(theta_names, theta, p_extra, keys, power, mask=None):
    base = dict(p_extra); base.update(dict(zip(theta_names, theta)))
    cols = []
    for i, nme in enumerate(theta_names):
        hi, lo = dict(base), dict(base)
        hi[nme] = theta[i] * 1.01; lo[nme] = theta[i] * 0.99
        a, b = simulate(hi, power=power, lumped=True), simulate(lo, power=power, lumped=True)
        col = np.concatenate([(a[k] - b[k])[mask] / 0.02 for k in keys])   # dy / dln(theta)
        cols.append(col)
    return np.array(cols).T

def fit_residual(train, r_max, r_abs=None):
    """Least-squares fit of g(z) = w . z to the derivative error of the physics model,
    then bound it: r = r_max(phys) * tanh(g / r_max). z = [1, (Tg - 500)/500, P/P_max]."""
    q = dict(BASE); q.update({"hours": train["hours"], "T_sp": train["T_sp"]})
    meas = simulate({"T_sp": train["T_sp"], "hours": train["hours"]}, lumped=True, port=0.05)
    P = meas["P"]
    # physics derivative evaluated at the measured (or estimated) state, one step at a time
    Tg, Tw, TL = meas["Tg"][:-1], meas["Tw"][:-1], meas["Ts"][:-1]
    A = q["m_L"] / (RHO * q["L"])
    dphys = (q["eta"] * P[1:] - (q["h_c"] + h_rad(Tg, TL, q["eps"])) * A * (Tg - TL) - q["UA_w"] * (Tg - Tw)) / q["C_g"]
    dmeas = np.diff(meas["Tg"]) / q["dt"]
    Z = np.column_stack([np.ones_like(Tg), (Tg - 500) / 500, P[1:] / q["P_max"]])
    w, *_ = np.linalg.lstsq(Z, dmeas - dphys, rcond=None)
    def resid(Tg, P, d_phys):
        g = w @ np.array([1.0, (Tg - 500) / 500, P / q["P_max"]])
        bound = (r_abs if r_abs is not None else r_max * abs(d_phys)) + 1e-12
        return bound * np.tanh(g / bound)
    return w, resid

def arx_fit(meas):
    X = np.column_stack([meas["Tg"][:-1], meas["P"][1:] / 1e3, np.ones(len(meas["Tg"]) - 1)])
    coef, *_ = np.linalg.lstsq(X, meas["Tg"][1:], rcond=None)
    return coef

def arx_sim(coef, P, T0=T_AMB):
    T = np.zeros(len(P)); x = T0
    for k in range(len(P)):
        x = coef[0] * x + coef[1] * P[k] / 1e3 + coef[2]; T[k] = x
    return T

if __name__ == "__main__":
    print("Part 1: radiation coefficient and Biot number (steel k = 28 W/mK, eps 0.7, h_conv 20)")
    for T in (200, 500, 700, 900):
        print(f"  {T:4d} C  4*sigma*eps*T^3 = {4*0.7*SIGMA*(T+273.15)**3:6.1f} W/m2K")
    print(f"  exact h_rad gas 900 C / load 600 C = {h_rad(900, 600, 0.7):.1f} W/m2K")
    for L in (0.005, 0.010, 0.025, 0.050):
        bi, h = biot(L, 900, 0.7)
        print(f"  half-thickness {L*1000:4.0f} mm at 900 C: h_eff {h:5.1f}, Bi = {bi:.3f}")
    print(f"  half-thickness for Bi = 0.1 at 900 C: {0.1*K/biot(1,900,0.7)[1]*1000:.1f} mm; at 500 C: {0.1*K/biot(1,500,0.7)[1]*1000:.1f} mm")

    print("\nPart 2: cold load charged into a furnace already at 900 C (1,000 kg steel, 300 kW)")
    for L in (0.005, 0.025, 0.050):
        lu = simulate({"L": L, "preheated": True, "P_max": 300e3}, lumped=True); mn = simulate({"L": L, "preheated": True, "P_max": 300e3})
        t_l, t_c = time_to(lu, "Tc", 890), time_to(mn, "Tc", 890)
        dT = np.max(mn["Ts"] - mn["Tc"])
        print(f"  L = {L*1000:3.0f} mm: lumped reaches 890 C at {t_l:.2f} h, slab core at {t_c:.2f} h, max surface-core {dT:5.1f} C")

    print("\nPart 3: identifiability from sparse data, sigma = 5 C, one sample every 5 min")
    names5 = ("eta", "UA_amb", "eps")
    true5 = (0.85, 60.0, 0.7)
    ref = simulate({"hours": 12.0}, lumped=True)
    P_log = np.where(ref["t"] <= 8.0, ref["P"], 0.0)
    every = np.zeros(len(ref["t"]), bool); every[29::30] = True
    heat = every & (ref["t"] <= 8.0)
    def report(label, names, theta, keys, power, mask):
        S = sensitivities(names, theta, {"hours": 12.0}, keys, power, mask)
        F = S.T @ S / 5.0 ** 2
        cov = np.linalg.inv(F); se = np.sqrt(np.diag(cov)); corr = cov / np.outer(se, se)
        off = np.abs(corr - np.eye(len(names))); i, j = np.unravel_index(np.argmax(off), off.shape)
        ses = "  ".join(f"{n} {v*100:.1f}%" for n, v in zip(names, se))
        print(f"  {label}\n     rel s.e.: {ses}\n     worst corr: {names[i]}-{names[j]} {corr[i,j]:+.3f}   cond(F) {np.linalg.cond(F):.1e}")
    report("A heat-up only, furnace TC, power logged", names5, true5, ["Tg"], P_log, heat)
    report("B + 4 h cool-down (power off)", names5, true5, ["Tg"], P_log, every)
    report("C heat-up + trailing load TC", names5, true5, ["Tg", "Ts"], P_log, heat)

    print("\nPart 4: physics-only vs physics + bounded residual vs black-box ARX")
    print("  truth has an unmodelled 0.05 m2 open-port radiation loss; train at 850 C, test at 950 C")
    w, resid = fit_residual({"T_sp": 850.0, "hours": 8.0}, r_max=0.3)
    tr = simulate({"T_sp": 850.0}, lumped=True, port=0.05)
    coef = arx_fit(tr)
    te = simulate({"T_sp": 950.0}, lumped=True, port=0.05)
    phys = simulate({"T_sp": 950.0}, lumped=True, power=te["P"])
    hyb = simulate({"T_sp": 950.0}, lumped=True, power=te["P"], resid=resid)
    _, resid_abs = fit_residual({"T_sp": 850.0, "hours": 8.0}, r_max=None, r_abs=0.02)
    hyb2 = simulate({"T_sp": 950.0}, lumped=True, power=te["P"], resid=resid_abs)
    arx = arx_sim(coef, te["P"])
    rm = lambda y: np.sqrt(np.mean((y - te["Tg"]) ** 2))
    print(f"  residual weights w = {np.round(w, 6)}")
    print(f"  test RMSE of furnace TC: physics only {rm(phys['Tg']):.1f} C, physics + residual bounded at 30% of physics {rm(hyb['Tg']):.1f} C, bounded at 0.02 C/s absolute {rm(hyb2['Tg']):.1f} C, ARX {rm(arx):.1f} C")
    arx_tr = arx_sim(coef, tr["P"]); print(f"  (ARX on its own training run: {np.sqrt(np.mean((arx_tr - tr['Tg'])**2)):.1f} C)")

    print("\nPart 5: the bound cannot flip the physics sign")
    phys_d = np.array([-2.0, -1.0, -0.2, 0.2, 1.0, 2.0])
    worst = phys_d + 0.3 * np.abs(phys_d) * np.tanh(-50 * np.sign(phys_d))
    print("  physics dT/dt:", phys_d, "\n  worst case with residual pushing against it:", np.round(worst, 2))
    print("  sign flips:", int(np.sum(np.sign(worst) != np.sign(phys_d))))
