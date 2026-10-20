"""Carburising kinetics practice set (numpy only).

1D Fick diffusion into a steel surface with a mass-transfer boundary
  -D dC/dx |_0 = beta (Cp - Cs),
carbon diffusivity from a Tibbetts-type correlation D(T, C), a backward-Euler
finite-difference solver, case depth, and fitting D and beta from profiles.
Synthetic data throughout. Run: python3 carburising-exercise.py
"""
import numpy as np

R_CAL = 1.987            # cal/(mol K)
C_CORE = 0.20            # wt% C, base steel
DEPTH_MM = 3.0
CASE_C = 0.40            # carbon case depth criterion, wt% C

def D_tibbetts(T_c, C):
    """Carbon diffusivity in austenite, m^2/s. Tibbetts-type correlation (cm^2/s inside):
    D = 0.47 exp(-1.6 C) exp(-(37000 - 6600 C) / (R T))."""
    T = T_c + 273.15
    return 0.47 * np.exp(-1.6 * C) * np.exp(-(37000.0 - 6600.0 * C) / (R_CAL * T)) * 1e-4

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

def carburise(T_c=925.0, Cp=0.90, hours=4.0, beta=1.5e-7, fD=1.0, n=61, dt=30.0, dirichlet=False, schedule=None):
    """Return depth grid (mm), final profile (wt%), and surface carbon history.
    beta in m/s (1.5e-7 m/s = 1.5e-5 cm/s). fD scales the diffusivity.
    schedule: optional list of (hours, Cp) stages, overrides Cp/hours."""
    stages = schedule or [(hours, Cp)]
    dx = DEPTH_MM / 1000 / (n - 1)
    C = np.full(n, C_CORE)
    hist = []
    for hrs, cp_stage in stages:
        for _ in range(int(round(hrs * 3600 / dt))):
            D = fD * D_tibbetts(T_c, C)
            Df = 0.5 * (D[1:] + D[:-1])                      # face diffusivities (lagged)
            a = np.zeros(n); b = np.ones(n); c = np.zeros(n); d = C.copy()
            r = dt / dx ** 2
            a[1:-1] = -r * Df[:-1]; c[1:-1] = -r * Df[1:]; b[1:-1] = 1 + r * (Df[:-1] + Df[1:])
            if dirichlet:
                b[0] = 1.0; c[0] = 0.0; d[0] = cp_stage
            else:  # half-cell at the surface: (dx/2) dC/dt = beta (Cp - C0) - Df0 (C0 - C1)/dx
                g = 2 * dt / dx
                b[0] = 1 + g * beta + 2 * r * Df[0]; c[0] = -2 * r * Df[0]; d[0] = C[0] + g * beta * cp_stage
            b[-1] = 1.0; a[-1] = 0.0; d[-1] = C_CORE                 # deep core stays at base carbon
            C = thomas(a, b, c, d)
            hist.append(C[0])
    x = np.linspace(0, DEPTH_MM, n)
    return x, C, np.array(hist)

def case_depth(x, C, level=CASE_C):
    i = np.nonzero(C < level)[0]
    if len(i) == 0: return x[-1]
    i = i[0]
    if i == 0: return 0.0
    return x[i - 1] + (C[i - 1] - level) / (C[i - 1] - C[i]) * (x[i] - x[i - 1])

def fim(theta, design, sigma):
    """theta = (ln fD, ln beta). design: list of (hours, kind) with kind 'profile' or 'depth'."""
    def outputs(th):
        y = []
        for hrs, kind in design:
            x, C, _ = carburise(hours=hrs, fD=np.exp(th[0]), beta=np.exp(th[1]))
            if kind == "profile":
                y.extend(np.interp(np.arange(0.05, 1.55, 0.1), x, C))
            else:
                y.append(case_depth(x, C))
        return np.array(y)
    S = []
    for i in range(2):
        e = np.zeros(2); e[i] = 0.01
        S.append((outputs(theta + e) - outputs(theta - e)) / 0.02)
    S = np.array(S).T
    sig = np.array([sigma[k] for hrs, k in design for _ in (range(15) if k == "profile" else range(1))])
    Sw = S / sig[:, None]
    return Sw.T @ Sw

if __name__ == "__main__":
    print("Part 1: carbon diffusivity D(T, C), m^2/s")
    for T in (875, 925, 950):
        print(f"  {T} C: C=0.2 -> {D_tibbetts(T, 0.2):.2e}   C=0.8 -> {D_tibbetts(T, 0.8):.2e}")

    print("\nPart 2: 925 C, Cp 0.90, 4 h, beta 1.5e-5 cm/s")
    x, C, h = carburise()
    xd, Cd, _ = carburise(dirichlet=True)
    print(f"  surface carbon {C[0]:.3f} %C (ideal surface-fixed: {Cd[0]:.2f}); case depth to 0.40 %C {case_depth(x, C):.2f} mm (ideal {case_depth(xd, Cd):.2f} mm)")
    print(f"  surface carbon after 15 min / 1 h / 2 h: {h[29]:.3f} / {h[119]:.3f} / {h[239]:.3f}")
    print(f"  Harris rule of thumb 0.635*sqrt(t h) total case: {0.635*np.sqrt(4):.2f} mm (a different, total-case definition)")

    print("\nPart 3: case depth grows like sqrt(time)")
    for hrs in (1, 2, 4, 8, 12):
        x, C, _ = carburise(hours=hrs)
        cd = case_depth(x, C)
        print(f"  {hrs:2d} h: case depth {cd:.2f} mm, depth/sqrt(t) {cd/np.sqrt(hrs):.3f} mm/sqrt(h), Cs {C[0]:.3f}")

    print("\nPart 4: does beta matter? case depth at 4 h for beta x 0.25 ... x 4, and Cs")
    for m in (0.25, 0.5, 1, 2, 4):
        x, C, _ = carburise(beta=1.5e-7 * m)
        x_l, C_l, _ = carburise(beta=1.5e-7 * m, hours=12)
        print(f"  beta x{m:<4}: 4 h depth {case_depth(x, C):.2f} mm, Cs {C[0]:.3f} | 12 h depth {case_depth(x_l, C_l):.2f} mm, Cs {C_l[0]:.3f}")

    print("\nPart 5: identifiability of (D scale, beta) - Fisher information, log-parameters")
    th = np.log([1.0, 1.5e-7])
    sig = {"profile": 0.02, "depth": 0.03}      # 0.02 %C per profile point, 0.03 mm per case depth
    designs = {
        "one case depth (4 h)": [(4, "depth")],
        "three case depths (1, 4, 8 h)": [(1, "depth"), (4, "depth"), (8, "depth")],
        "one profile (4 h, 15 points)": [(4, "profile")],
        "two profiles (1 h + 8 h)": [(1, "profile"), (8, "profile")],
    }
    for label, des in designs.items():
        F = fim(th, des, sig)
        ev = np.linalg.eigvalsh(F)
        if ev[0] < 1e-9 * ev[-1]:
            print(f"  {label}: Fisher matrix rank 1 -> only one combination identifiable")
            continue
        cov = np.linalg.inv(F); se = np.sqrt(np.diag(cov)); corr = cov[0, 1] / (se[0] * se[1])
        print(f"  {label}: s.e. D {se[0]*100:.1f}%  beta {se[1]*100:.1f}%  corr {corr:+.3f}")

    print("\nPart 6: fit (D scale, beta) to a noisy synthetic profile by Gauss-Newton")
    rng = np.random.default_rng(3)
    depths = np.arange(0.05, 1.55, 0.1)
    truth = (1.15, 2.0e-7)
    y = []
    for hrs in (1, 8):
        x, C, _ = carburise(hours=hrs, fD=truth[0], beta=truth[1])
        y.extend(np.interp(depths, x, C) + rng.normal(0, 0.02, len(depths)))
    y = np.array(y)
    def model(th):
        out = []
        for hrs in (1, 8):
            x, C, _ = carburise(hours=hrs, fD=np.exp(th[0]), beta=np.exp(th[1]))
            out.extend(np.interp(depths, x, C))
        return np.array(out)
    th = np.log([1.0, 1.0e-7])
    for it in range(8):
        r = y - model(th)
        J = np.array([(model(th + e) - model(th - e)) / 0.02 for e in (np.array([0.01, 0]), np.array([0, 0.01]))]).T
        step, *_ = np.linalg.lstsq(J, r, rcond=None)
        th = th + step
        if np.max(np.abs(step)) < 1e-4: break
    cov = np.linalg.inv(J.T @ J / 0.02 ** 2); se = np.sqrt(np.diag(cov))
    print(f"  truth D x{truth[0]}, beta {truth[1]*100:.2e} cm/s")
    print(f"  fit   D x{np.exp(th[0]):.3f} (+/-{se[0]*100:.1f}%), beta {np.exp(th[1])*100:.2e} cm/s (+/-{se[1]*100:.1f}%), {it+1} iterations, RMS residual {np.sqrt(np.mean(r**2)):.4f} %C")

    print("\nPart 7: explicit vs implicit")
    dx = DEPTH_MM / 1000 / 60
    Dmax = D_tibbetts(950, 1.2)
    print(f"  dx {dx*1e6:.0f} um, D max {Dmax:.2e}: explicit stability needs dt <= {dx**2/(2*Dmax):.1f} s; the backward-Euler solver above uses 30 s")
