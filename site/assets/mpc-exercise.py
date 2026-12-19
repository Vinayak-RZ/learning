"""MPC vs PI on a toy furnace zone (numpy only).

Same model and controller as the lesson's widget: a first-order-plus-dead-time zone,
a PI loop tuned with SIMC rules, and a linear MPC solved as a box-constrained QP with
FISTA (accelerated projected gradient). Part 2 ranks candidate models by one-step and
30-minute free-run error on an open-loop step test of the same zone. All numbers are illustrative.

Run:  python3 mpc-exercise.py
"""
import numpy as np

K, TAU, THETA, TAMB = 12.0, 20.0, 3, 20.0      # degC per % heater, minutes, minutes, degC
T0, R0, R1, STEP_AT, LOAD_AT, LOAD_DROP, STEPS = 820.0, 820.0, 850.0, 5, 140, 25.0, 240


def plant_step(T, u_delayed, K=K, tau=TAU):
    a = np.exp(-1.0 / tau)
    return a * T + (1 - a) * (TAMB + K * u_delayed)


class PI:
    """SIMC-tuned PI (tau_c = 2 min) with clamping anti-windup."""
    def __init__(self, K=K, tau=TAU, theta=THETA, tau_c=2.0):
        self.Kc = tau / (K * (tau_c + theta))
        self.Ti = min(tau, 4 * (tau_c + theta))
        self.I = None

    def step(self, T, r, u_prev):
        e = r - T
        if self.I is None:
            self.I = u_prev - self.Kc * e
        u = self.Kc * e + self.I
        uc = float(np.clip(u, 0, 100))
        if u == uc:
            self.I += self.Kc / self.Ti * e
        return uc


class MPC:
    """Linear MPC: N-step prediction, M moves (held after), move penalty lam,
    soft upper limit Tmax with weight rho, heater bounds 0..100 %, offset-free bias."""
    def __init__(self, N=30, M=6, lam=5.0, Tmax=853.0, rho=30.0, K=K, tau=TAU, theta=THETA, iters=250):
        self.N, self.M, self.lam, self.Tmax, self.rho, self.iters = N, M, lam, Tmax, rho, iters
        self.a = np.exp(-1.0 / tau)
        self.b = (1 - self.a) * K
        self.th = int(round(theta))
        G = np.zeros((N, M))
        for i in range(1, N + 1):
            for t in range(0, i - self.th):
                G[i - 1, min(t, M - 1)] += self.a ** (i - 1 - self.th - t) * self.b
        self.G = G
        L = np.linalg.norm(G, 2) ** 2
        self.lip = max(1e-6, 2 * (L * (1 + rho) + lam * 4))
        self.d_hat, self.T_pred, self.warm = 0.0, None, None

    def step(self, T_meas, r, u_hist):
        a, b, th, N, M = self.a, self.b, self.th, self.N, self.M
        if self.T_pred is not None:
            self.d_hat += 0.1 * np.clip(T_meas - self.T_pred, -3, 3)
        free, T, n = np.zeros(N), T_meas, len(u_hist)
        for i in range(1, N + 1):
            idx = n - th + (i - 1)
            T = a * T + (1 - a) * TAMB + (b * u_hist[max(0, idx)] if idx < n else 0.0) + self.d_hat
            free[i - 1] = T
        u_prev = u_hist[-1]
        u = np.full(M, u_prev) if self.warm is None else np.r_[self.warm[1:], self.warm[-1]]
        y, tk = u.copy(), 1.0
        D = np.eye(M) - np.eye(M, k=-1)
        e0 = np.zeros(M); e0[0] = u_prev
        for _ in range(self.iters):
            Tp = free + self.G @ y
            g = self.G.T @ (2 * (Tp - r) + 2 * self.rho * np.maximum(0, Tp - self.Tmax))
            g += 2 * self.lam * D.T @ (D @ y - e0)
            un = np.clip(y - g / self.lip, 0, 100)
            tn = (1 + np.sqrt(1 + 4 * tk * tk)) / 2
            y = un + (tk - 1) / tn * (un - u)
            u, tk = un, tn
        self.warm = u
        u_in = u[0] if th == 0 else u_hist[max(0, n - th)]
        self.T_pred = a * T_meas + (1 - a) * TAMB + b * u_in + self.d_hat
        return float(u[0])


def run(kind, N=30, lam=5.0, Tmax=853.0, gain_err=0.0, theta_true=3):
    u_ss = (T0 - TAMB) / K
    ctl = PI() if kind == "pi" else MPC(N=N, lam=lam, Tmax=Tmax, K=K * (1 + gain_err))
    T, U, u_hist = [T0], [], [u_ss] * 12
    for k in range(STEPS):
        r = R1 if k >= STEP_AT else R0
        u = ctl.step(T[k], r, u_hist[-1]) if kind == "pi" else ctl.step(T[k], r, u_hist)
        u_hist.append(u); U.append(u)
        Tn = plant_step(T[k], u_hist[-1 - theta_true])
        if k == LOAD_AT:
            Tn -= LOAD_DROP
        T.append(Tn)
    T, U = np.array(T[:-1]), np.array(U)
    over = int((T > Tmax + 1e-9).sum())
    peak_step = T[STEP_AT:LOAD_AT].max()
    peak_load = T[LOAD_AT + 1:].max()
    moves = np.abs(np.diff(U)).sum()
    return over, peak_step, peak_load, moves


def hand_example(lam=1.0, u_max=100.0):
    """The lesson's by-hand example: no dead time, a = 0.9, b = 1.2 degC per %, one move held for N = 2."""
    b, a, T, u0, r = 1.2, 0.9, 820.0, 200.0 / 3, 850.0
    g1, g2 = b, (a * b + b)                     # T1 = T + g1*du, T2 = T + g2*du
    du = (g1 * (r - T) + g2 * (r - T)) / (g1 ** 2 + g2 ** 2 + lam)
    du_c = min(du, u_max - u0)
    return du, u0 + du, u0 + du_c, T + g2 * du

# --- Part 2: one-step vs free-run ranking on an open-loop step test of the same zone ---

def heater_open_loop(k, u_ss):
    if k < 10:
        return u_ss
    if k < 70:
        return 80.0
    if k < 120:
        return u_ss
    if k < 180:
        return 50.0
    return 90.0


def record_open_loop():
    u_ss = (T0 - TAMB) / K
    T, U, u_hist = [T0], [], [u_ss] * 12
    for k in range(STEPS):
        u = heater_open_loop(k, u_ss)
        u_hist.append(u)
        U.append(u)
        T.append(plant_step(T[k], u_hist[-1 - THETA]))
    return np.array(T[:-1]), np.array(U), u_ss


def u_at(U, u_ss, k):
    return u_ss if k < 0 else U[k]


def fopdt_predict(Tnow, u_delayed, Km, taum):
    a = np.exp(-1.0 / taum)
    return a * Tnow + (1 - a) * (TAMB + Km * u_delayed)


def rank_models(H=30):
    T, U, u_ss = record_open_loop()
    n = len(T)

    def fopdt(Km, taum, thetam):
        def one(k):
            return fopdt_predict(T[k], u_at(U, u_ss, k - thetam), Km, taum)

        def free_from(k0, Hloc):
            pred = [T[k0]]
            y = T[k0]
            for i in range(Hloc):
                y = fopdt_predict(y, u_at(U, u_ss, k0 + i - thetam), Km, taum)
                pred.append(y)
            return pred

        return one, free_from

    def slope_one(k):
        d = 0.0 if k == 0 else T[k] - T[k - 1]
        return T[k] + d

    def slope_free(k0, Hloc):
        d = 0.0 if k0 == 0 else T[k0] - T[k0 - 1]
        pred, y = [T[k0]], T[k0]
        for _ in range(Hloc):
            y = y + d
            pred.append(y)
        return pred

    def hold_one(k):
        return T[k]

    def hold_free(k0, Hloc):
        return [T[k0]] + [T[k0]] * Hloc

    models = [
        ("Keep last slope", slope_one, slope_free),
        ("Dead time 5 min", *fopdt(12.0, 20.0, 5)),
        ("Time constant 40 min", *fopdt(12.0, 40.0, 3)),
        ("Hold last temperature", hold_one, hold_free),
        ("Matched zone model", *fopdt(12.0, 20.0, 3)),
    ]
    rows = []
    for name, one, free_from in models:
        e1 = [abs(one(k) - T[k + 1]) for k in range(n - 1)]
        eH = []
        for k0 in range(n - 1):
            Hloc = min(H, n - 1 - k0)
            pred = free_from(k0, Hloc)
            eH.extend(abs(pred[i] - T[k0 + i]) for i in range(1, Hloc + 1))
        rows.append((name, float(np.mean(e1)), float(np.mean(eH))))
    r1 = {name: i + 1 for i, (name, *_) in enumerate(sorted(rows, key=lambda r: r[1]))}
    rH = {name: i + 1 for i, (name, *_) in enumerate(sorted(rows, key=lambda r: r[2]))}
    return [(name, m1, mH, r1[name], rH[name]) for name, m1, mH in rows]


if __name__ == "__main__":
    presets = {
        "1 loose limit 870":        dict(Tmax=870.0),
        "2 tight limit 853":        dict(Tmax=853.0),
        "3 short horizon N=4":      dict(N=4),
        "4 true dead time 5 min":   dict(theta_true=5),
        "5 model gain 20% low":     dict(gain_err=-0.2),
    }
    print(f"{'preset':26s} {'ctl':4s} {'min over':>8s} {'peak step':>9s} {'peak load':>9s} {'moves %':>8s}")
    for name, kw in presets.items():
        for kind in ("pi", "mpc"):
            kw2 = dict(kw); Tmax = kw2.pop("Tmax", 853.0)
            theta = kw2.pop("theta_true", 3)
            res = run(kind, Tmax=Tmax, theta_true=theta, **kw2) if kind == "mpc" else run("pi", Tmax=Tmax, theta_true=theta)
            print(f"{name:26s} {kind:4s} {res[0]:8d} {res[1]:9.1f} {res[2]:9.1f} {res[3]:8.0f}")
    du, u_opt, u_clip, T2 = hand_example()
    print(f"\nHand example: du* = {du:.2f} %, u* = {u_opt:.2f} %, predicted T2 = {T2:.1f} degC; with u_max 75 %: u = {hand_example(u_max=75)[2]:.2f} %")
    print(f"Holding u* forever would settle at {TAMB + K * u_opt:.0f} degC: the short horizon cannot see that.")

    print("\nPart 2 · one-step vs 30-min free-run MAE on the open-loop step test, °C")
    print(f"{'model':24s} {'one-step':>8s} {'free-run':>8s} {'rank 1':>7s} {'rank H':>7s}")
    for name, m1, mH, r1, rH in rank_models(30):
        print(f"{name:24s} {m1:8.2f} {mH:8.2f} {r1:7d} {rH:7d}")
    print("The matched zone model uses the plant's own gain, time constant and dead time.")
    print("Among the other four, one-step picks 'Keep last slope'; free-run picks 'Dead time 5 min'.")
