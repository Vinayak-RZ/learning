"""CasADi and acados hands-on (needs: pip install casadi numpy; acados optional).

A two-state furnace: gas/elements T_g and a lumped load T_L, with radiation, heated by
logged power P. The furnace TC measures T_g; the load is hidden; the efficiency eta
drifts slowly (element ageing). Synthetic data throughout.

Parts
  1  model in CasADi, fixed-step RK4 vs collocation vs adaptive CVODES
  2  EKF with an augmented random-walk state for eta (Jacobians from CasADi)
  3  MHE with Opti + IPOPT, compared with the EKF after a bad restart
  4  code generation: the RK4 step and its Jacobian to C, compiled and reloaded
  5  acados: the same model as an ERK integrator through acados_template (skipped if absent)
  6  acados: real-time MPC with SQP-RTI and HPIPM (skipped if absent)
Run: python3 casadi-acados-exercise.py
"""
import os, sys, time, shutil, subprocess, tempfile
import numpy as np
import casadi as ca

DT = 10.0
GAS_MAX = 960.0           # Part 6 gas-temperature limit, C
SIG, T_AMB = 5.67e-8, 30.0
C_G, C_L, A_L, H_C, EPS, UA = 2.0e5, 6.5e5, 5.1, 20.0, 0.7, 52.0

# ------------------------------------------------------------------ 1. model
x = ca.SX.sym("x", 3)            # T_g, T_L, eta  (eta is a slow parameter carried as a state)
u = ca.SX.sym("u")               # power, W
Tg, TL, eta = x[0], x[1], x[2]
a, b = Tg + 273.15, TL + 273.15
h = H_C + EPS * SIG * (a * a + b * b) * (a + b)          # convection + linearised radiation
q_load = h * A_L * (Tg - TL)
xdot = ca.vertcat((eta * u - q_load - UA * (Tg - T_AMB)) / C_G, q_load / C_L, 0)
f = ca.Function("f", [x, u], [xdot], ["x", "u"], ["xdot"])

def rk4_step(nsub=1):
    xk, uk = ca.SX.sym("xk", 3), ca.SX.sym("uk")
    h_ = DT / nsub; xn = xk
    for _ in range(nsub):
        k1 = f(xn, uk); k2 = f(xn + h_ / 2 * k1, uk); k3 = f(xn + h_ / 2 * k2, uk); k4 = f(xn + h_ * k3, uk)
        xn = xn + h_ / 6 * (k1 + 2 * k2 + 2 * k3 + k4)
    return ca.Function("F_rk4", [xk, uk], [xn], ["x", "u"], ["xnext"])

F = rk4_step(1)
dae = {"x": x, "p": u, "ode": xdot}
F_col = ca.integrator("F_col", "collocation", dae, 0, DT, {"number_of_finite_elements": 2, "interpolation_order": 3, "collocation_scheme": "radau"})
F_cv = ca.integrator("F_cv", "cvodes", dae, 0, DT, {"abstol": 1e-10, "reltol": 1e-10})

def power(k):
    """A logged power profile: full power heat-up, PI-like taper, a stop and a restart."""
    t = k * DT / 3600
    if t < 1.2: return 150e3
    if t < 3.0: return 60e3 + 40e3 * np.exp(-(t - 1.2) * 2)
    if t < 3.5: return 0.0
    if t < 4.0: return 150e3
    return 65e3

def simulate(n, F_, x0):
    X = np.zeros((n + 1, 3)); X[0] = x0
    for k in range(n):
        X[k + 1] = np.array(F_(x0=X[k], p=power(k))["xf"]).ravel() if "x0" in F_.name_in() else np.array(F_(X[k], power(k))).ravel()
    return X

def run_part1():
    print("Part 1: one 6 h heat-up, 2,160 steps of 10 s")
    n, x0 = 2160, np.array([30.0, 30.0, 0.85])
    t = time.perf_counter(); Xcv = simulate(n, F_cv, x0); t_cv = time.perf_counter() - t
    t = time.perf_counter(); Xr = simulate(n, F, x0); t_r = time.perf_counter() - t
    t = time.perf_counter(); Xc = simulate(n, F_col, x0); t_c = time.perf_counter() - t
    print(f"  CVODES (adaptive, tol 1e-10) reference: final T_g {Xcv[-1,0]:.3f}, T_L {Xcv[-1,1]:.3f} C, {t_cv*1e3:.0f} ms")
    print(f"  RK4 one step per 10 s:   max |error| {np.max(np.abs(Xr[:, :2]-Xcv[:, :2])):.4f} C, {t_r*1e3:.0f} ms")
    print(f"  Radau collocation, 2 el: max |error| {np.max(np.abs(Xc[:, :2]-Xcv[:, :2])):.4f} C, {t_c*1e3:.0f} ms")
    # adaptive cost varies with the state: count CVODES steps for a quiet and a busy interval
    F_cv(x0=Xcv[5], p=power(5)); s1 = F_cv.stats()["nsteps"]
    F_cv(x0=Xcv[1500], p=power(1500)); s2 = F_cv.stats()["nsteps"]
    print(f"  CVODES internal steps for one 10 s interval: {s1} during heat-up, {s2} during hold (varies; RK4 is always 4 evaluations)")
    return Xcv

# ------------------------------------------------------------------ 2. EKF
def make_truth(n, seed=0):
    rng = np.random.default_rng(seed)
    X = np.zeros((n + 1, 3)); X[0] = [30.0, 30.0, 0.85]
    for k in range(n):
        X[k + 1] = np.array(F(X[k], power(k))).ravel()
        X[k + 1, 2] = 0.85 - 0.10 * min(1.0, (k + 1) / n * 1.5)   # eta drifts 0.85 -> 0.75
    y = X[:, 0] + rng.normal(0, 2.0, n + 1)                         # furnace TC, sd 2 C
    return X, y

Fx = ca.Function("Fx", [x, u], [ca.jacobian(F(x, u), x)])
H = np.array([[1.0, 0.0, 0.0]])
Q = np.diag([0.05 ** 2, 0.05 ** 2, (2e-4) ** 2])       # process noise per step; eta random walk
R = np.array([[2.0 ** 2]])

def ekf(y, x0, P0, n):
    xh, P = np.array(x0, float), np.array(P0, float)
    Xh, nis = np.zeros((n + 1, 3)), []
    Xh[0] = xh
    for k in range(n):
        A = np.array(Fx(xh, power(k)))
        xh = np.array(F(xh, power(k))).ravel(); P = A @ P @ A.T + Q
        S = H @ P @ H.T + R; K = P @ H.T @ np.linalg.inv(S)
        innov = y[k + 1] - xh[0]
        nis.append(float(innov * innov / S[0, 0]))
        xh = xh + (K * innov).ravel(); P = (np.eye(3) - K @ H) @ P
        Xh[k + 1] = xh
    return Xh, np.array(nis)

def run_part2(n=2160):
    print("\nPart 2: EKF on the furnace TC only, eta as a random-walk state")
    X, y = make_truth(n)
    Xh, nis = ekf(y, [30.0, 30.0, 0.85], np.diag([4.0, 4.0, 0.01 ** 2]), n)
    late = slice(n // 3, None)
    print(f"  load T RMSE {np.sqrt(np.mean((Xh[:,1]-X[:,1])**2)):.2f} C; eta at end {Xh[-1,2]:.3f} (truth {X[-1,2]:.3f})")
    lo, hi = 0.00098, 5.024    # 95% band of chi-square with 1 dof
    print(f"  NIS mean {nis.mean():.2f} (ideal 1.00); fraction inside 95% band {np.mean((nis>lo)&(nis<hi)):.3f}")
    return X, y

# ------------------------------------------------------------------ 3. MHE
def mhe_solver(N):
    opti = ca.Opti()
    Xv = opti.variable(3, N + 1); W = opti.variable(3, N)
    Y = opti.parameter(N + 1); U = opti.parameter(N); X0 = opti.parameter(3); P0i = opti.parameter(3, 3)
    J = ca.mtimes([(Xv[:, 0] - X0).T, P0i, Xv[:, 0] - X0])
    Qi = np.linalg.inv(Q)
    for k in range(N):
        opti.subject_to(Xv[:, k + 1] == F(Xv[:, k], U[k]) + W[:, k])
        J += ca.mtimes([W[:, k].T, Qi, W[:, k]])
    J += ca.sumsqr(Y - Xv[0, :].T) / R[0, 0]
    opti.subject_to(opti.bounded(0.5, Xv[2, :], 1.0))            # physical bounds MHE can use, EKF can't
    opti.subject_to(Xv[1, :] >= T_AMB - 5)
    opti.minimize(J)
    opti.solver("ipopt", {"print_time": False}, {"print_level": 0, "max_iter": 50, "sb": "yes"})
    return opti, Xv, Y, U, X0, P0i

def run_part3(X, y, n=360, N=15):
    print(f"\nPart 3: restart with a bad guess (load estimated at 400 C, truth 30 C), first {n*DT/3600:.0f} h")
    x_bad, P_bad = [30.0, 400.0, 0.85], np.diag([4.0, 100.0 ** 2, 0.01 ** 2])
    Xe, _ = ekf(y, x_bad, P_bad, n)
    opti, Xv, Y, U, X0, P0i = mhe_solver(N)
    Xm = np.zeros((n + 1, 3)); Xm[:N + 1] = Xe[:N + 1]
    t0 = time.perf_counter(); prior = np.array(x_bad); times = []
    for k in range(N, n + 1):
        opti.set_value(Y, y[k - N:k + 1]); opti.set_value(U, [power(j) for j in range(k - N, k)])
        # arrival cost: the previous window's smoothed estimate of the new window's first state
        opti.set_value(X0, prior); opti.set_value(P0i, np.linalg.inv(P_bad) if k == N else np.linalg.inv(np.diag([4.0, 25.0, 0.01 ** 2])))
        ts = time.perf_counter(); sol = opti.solve(); times.append(time.perf_counter() - ts)
        Xs = sol.value(Xv); Xm[k] = Xs[:, -1]; prior = Xs[:, 1]
        opti.set_initial(Xv, np.hstack([Xs[:, 1:], Xs[:, -1:]]))
    err_e, err_m = np.abs(Xe[:, 1] - X[:n + 1, 1]), np.abs(Xm[:, 1] - X[:n + 1, 1])
    w = slice(30, 241)          # minutes 5 to 40 after the restart
    print(f"  load T error at 10 / 20 / 40 min: EKF {err_e[60]:.1f} / {err_e[120]:.1f} / {err_e[240]:.1f} C,"
          f" MHE {err_m[60]:.1f} / {err_m[120]:.1f} / {err_m[240]:.1f} C")
    print(f"  mean |error| over minutes 5-40: EKF {err_e[w].mean():.1f} C, MHE {err_m[w].mean():.1f} C; minutes 40-60: EKF {err_e[240:].mean():.1f}, MHE {err_m[240:].mean():.1f}")
    print(f"  MHE (N = {N}, IPOPT from Python): median {np.median(times)*1e3:.0f} ms per step")

# ------------------------------------------------------------------ 4. code generation
def run_part4():
    print("\nPart 4: generate C for the RK4 step and its Jacobian, compile, reload")
    cc = shutil.which("gcc") or shutil.which("cc")
    if not cc:
        print("  no C compiler found; skipping"); return
    d = tempfile.mkdtemp()
    G = ca.Function("furnace_step", [x, u], [F(x, u), ca.jacobian(F(x, u), x)], ["x", "u"], ["xnext", "A"])
    cg = ca.CodeGenerator("furnace_step.c", {"with_header": True})
    cg.add(G); cg.generate(d + os.sep)
    so = os.path.join(d, "furnace_step.so")
    subprocess.run([cc, "-O2", "-fPIC", "-shared", os.path.join(d, "furnace_step.c"), "-o", so], check=True)
    Gc = ca.external("furnace_step", so)
    xt, ut = np.array([600.0, 350.0, 0.8]), 120e3
    a1, a2 = G(xt, ut), Gc(xt, ut)
    diff = max(float(ca.mmax(ca.fabs(a1[0] - a2[0]))), float(ca.mmax(ca.fabs(a1[1] - a2[1]))))
    lines = sum(1 for _ in open(os.path.join(d, "furnace_step.c")))
    t = time.perf_counter()
    for _ in range(20000): Gc(xt, ut)
    per = (time.perf_counter() - t) / 20000
    print(f"  generated furnace_step.c: {lines} lines; compiled .so matches symbolic to {diff:.1e}")
    print(f"  call through Python wrapper: {per*1e6:.1f} us (the C itself is far faster; the wrapper dominates)")

# ------------------------------------------------------------------ 5. acados (optional)
def run_part5():
    print("\nPart 5: acados ERK integrator from the same CasADi expressions")
    try:
        from acados_template import AcadosModel, AcadosSim, AcadosSimSolver
    except Exception as e:
        print(f"  acados_template not importable ({type(e).__name__}); skipping. Exercises 1-4 are CasADi-only.")
        return
    model = AcadosModel(); model.name = "furnace"
    model.x = x; model.u = u; model.xdot = ca.SX.sym("xdot", 3)
    model.f_expl_expr = xdot; model.f_impl_expr = model.xdot - xdot
    sim = AcadosSim(); sim.model = model
    sim.solver_options.T = DT; sim.solver_options.integrator_type = "ERK"
    sim.solver_options.num_stages = 4; sim.solver_options.num_steps = 1
    sim.code_gen_options.code_export_directory = os.path.join(tempfile.mkdtemp(), "c_generated_code")
    kw = {}
    if not shutil.which("make"):
        from acados_template.builders import CMakeBuilder
        b = CMakeBuilder(); b.generator = "Ninja"; b.options_on = ['BUILD_ACADOS_SIM_SOLVER_LIB']; b.additional_cmake_options = ""; kw["cmake_builder"] = b
    s = AcadosSimSolver(sim, verbose=False, **kw)
    xt = np.array([600.0, 350.0, 0.8])
    s.set("x", xt); s.set("u", np.array([120e3])); s.solve(); xa = s.get("x")
    xr = np.array(F(xt, 120e3)).ravel()
    t = time.perf_counter()
    for _ in range(20000):
        s.set("x", xt); s.set("u", np.array([120e3])); s.solve()
    per = (time.perf_counter() - t) / 20000
    print(f"  acados ERK4 vs CasADi RK4, one step: max diff {np.max(np.abs(xa - xr)):.1e} C")
    print(f"  acados solve() reports {s.get('time_tot')*1e6:.2f} us inside C; {per*1e6:.1f} us per step including the Python calls")

def run_part6():
    print(f"\nPart 6: acados real-time MPC (SQP-RTI) on the same model: heat the load to 900 C, gas below {GAS_MAX:.0f} C")
    try:
        from acados_template import AcadosModel, AcadosOcp, AcadosOcpSolver
    except Exception as e:
        print(f"  acados_template not importable ({type(e).__name__}); skipping."); return
    model = AcadosModel(); model.name = "furnace_mpc"
    model.x = x; model.u = u; model.xdot = ca.SX.sym("xdot", 3)
    model.f_expl_expr = xdot; model.f_impl_expr = model.xdot - xdot
    ocp = AcadosOcp(); ocp.model = model
    Nh, Tf = 20, 1200.0                                   # 20 intervals of 60 s
    ocp.solver_options.N_horizon = Nh; ocp.solver_options.tf = Tf
    ocp.cost.cost_type = "LINEAR_LS"; ocp.cost.cost_type_e = "LINEAR_LS"
    ocp.cost.Vx = np.array([[0, 1, 0], [0, 0, 0]]); ocp.cost.Vu = np.array([[0], [1]])
    ocp.cost.W = np.diag([1.0, 1e-10]); ocp.cost.yref = np.array([900.0, 0.0])
    ocp.cost.Vx_e = np.array([[0, 1, 0]]); ocp.cost.W_e = np.array([[1.0]]); ocp.cost.yref_e = np.array([900.0])
    ocp.constraints.lbu = np.array([0.0]); ocp.constraints.ubu = np.array([150e3]); ocp.constraints.idxbu = np.array([0])
    ocp.constraints.lbx = np.array([0.0]); ocp.constraints.ubx = np.array([GAS_MAX]); ocp.constraints.idxbx = np.array([0])
    ocp.constraints.x0 = np.array([30.0, 30.0, 0.85])
    ocp.solver_options.integrator_type = "ERK"; ocp.solver_options.sim_method_num_stages = 4; ocp.solver_options.sim_method_num_steps = 6
    ocp.solver_options.nlp_solver_type = "SQP_RTI"; ocp.solver_options.qp_solver = "PARTIAL_CONDENSING_HPIPM"
    ocp.solver_options.hessian_approx = "GAUSS_NEWTON"
    ocp.code_gen_options.code_export_directory = os.path.join(tempfile.mkdtemp(), "c_generated_code")
    kw = {}
    if not shutil.which("make"):
        from acados_template.builders import CMakeBuilder
        b = CMakeBuilder(); b.generator = "Ninja"; b.options_on = ["BUILD_ACADOS_OCP_SOLVER_LIB"]; b.additional_cmake_options = ""; kw["cmake_builder"] = b
    solver = AcadosOcpSolver(ocp, verbose=False, **kw)
    xk = np.array([30.0, 30.0, 0.85]); times, Tg_max, hit, fails = [], 0.0, None, 0
    for k in range(240):                                   # 4 h of 60 s control steps
        solver.set(0, "lbx", xk); solver.set(0, "ubx", xk)
        status = solver.solve(); times.append(solver.get_stats("time_tot"))
        fails += status != 0          # always check: a failed QP still returns a u
        uk = float(solver.get(0, "u")[0])
        for _ in range(6): xk = np.array(F(xk, uk)).ravel()
        Tg_max = max(Tg_max, xk[0])
        if hit is None and xk[1] >= 890: hit = (k + 1) / 60
    print(f"  load reaches 890 C after {hit:.2f} h; final load {xk[1]:.1f} C; max gas {Tg_max:.1f} C (limit {GAS_MAX:.0f})")
    print(f"  SQP-RTI step inside C: median {np.median(times)*1e3:.3f} ms, max {np.max(times)*1e3:.3f} ms (N = 20, 3 states); solver failures {fails} of 240")

if __name__ == "__main__":
    print(f"casadi {ca.__version__}, numpy {np.__version__}, python {sys.version.split()[0]}")
    run_part1()
    X, y = run_part2()
    run_part3(X, y)
    run_part4()
    run_part5()
    run_part6()
