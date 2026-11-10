"""
Inside a CNC machining centre: axis loops, circle tests, thermal growth, spindle power
and what spindle load can and cannot tell you.

EDUCATIONAL MODELS ONLY. All machine values are illustrative assumptions, not data from
any real machine, and nothing here is a tuning procedure, a PLC program or a fixture design.

Axis model (one per axis, X and Y):
  * position loop: proportional gain Kv (1/s) on the position error, plus optional
    velocity feedforward kff (0 = none, 1 = full commanded velocity added)
  * velocity loop (with the current loop inside it) lumped as a first-order lag tau_v
  * motor-side position x_m integrates motor velocity
  * backlash b: the table only moves when the screw pushes on one flank (dead band)
  * semi-closed loop: feedback is the motor-side position (rotary encoder);
    closed loop: feedback is the table position (linear scale, assumed thermally stable)
  * thermal growth: a screw at temperature rise dT puts the table at
    x_fixed + (x - x_fixed) * (1 + alpha * dT) when position is read at the motor
Needs Python 3.9+ and numpy. Runs in a few seconds.
"""
import numpy as np

ALPHA_STEEL = 11.5e-6    # 1/K, linear expansion of steel (typical handbook value)


def axis_run(x_ref, v_ref, dt, Kv=30.0, tau_v=0.004, kff=0.0, backlash=0.0, comp=0.0,
             closed=False, dT=0.0, x_fixed=-300.0):
    """Simulate one axis following x_ref (mm) with velocity v_ref (mm/s). Returns table position (mm)."""
    n = len(x_ref)
    xm = x_ref[0]                      # motor-side position (mm, as read through the screw)
    vm = v_ref[0]
    gap = backlash / 2.0
    xt_nom = xm - np.sign(v_ref[0]) * gap   # table, before thermal growth
    last_dir = np.sign(v_ref[0]) or 1.0
    out = np.empty(n)
    for k in range(n):
        d = np.sign(v_ref[k]) or last_dir
        last_dir = d
        cmd = x_ref[k] + d * comp / 2.0        # backlash compensation adds half the set value per direction
        scale = 1.0 + ALPHA_STEEL * dT
        xt = x_fixed + (xt_nom - x_fixed) * scale   # real table position, screw grown
        out[k] = xt                        # table position at the start of the sample
        fb = xt if closed else xm
        target = x_ref[k] if closed else cmd
        v_cmd = Kv * (target - fb) + kff * v_ref[k]
        vm += (v_cmd - vm) * dt / tau_v
        xm += vm * dt
        if xm - xt_nom > gap:              # screw pushes the table forwards
            xt_nom = xm - gap
        elif xt_nom - xm > gap:            # screw pushes the table backwards
            xt_nom = xm + gap
    return out


def circle_test(R=25.0, feed=2000.0, cx=0.0, cy=0.0, revs=1.5, dt=2e-4, X=None, Y=None):
    """XY circle (counter-clockwise) like a ballbar test. Returns angle and radial error (um) for the last turn."""
    X, Y = X or {}, Y or {}
    v = feed / 60.0
    w = v / R
    t = np.arange(0.0, revs * 2 * np.pi / w, dt)
    th = w * t
    xr, yr = cx + R * np.cos(th), cy + R * np.sin(th)
    vx, vy = -R * w * np.sin(th), R * w * np.cos(th)
    xa = axis_run(xr, vx, dt, **X)
    ya = axis_run(yr, vy, dt, **Y)
    keep = t >= (revs - 1) * 2 * np.pi / w
    xa, ya, ang = xa[keep], ya[keep], np.mod(th[keep], 2 * np.pi)
    # least-squares circle fit, as a ballbar analysis centres the data
    A = np.c_[2 * xa, 2 * ya, np.ones_like(xa)]
    sol, *_ = np.linalg.lstsq(A, xa ** 2 + ya ** 2, rcond=None)
    x0, y0 = sol[0], sol[1]
    r_fit = np.hypot(xa - x0, ya - y0)
    r_raw = np.hypot(xa - cx, ya - cy)
    return {
        "angle": ang, "radial_um": (r_raw - R) * 1000,
        "mean_radius_um": (r_raw.mean() - R) * 1000,
        "circularity_um": (r_fit.max() - r_fit.min()) * 1000,
        "centre_um": (np.hypot(x0 - cx, y0 - cy)) * 1000,
        "centre_xy_um": ((x0 - cx) * 1000, (y0 - cy) * 1000),
    }


def spindle(n, D=63.0, z=5, fz=0.15, ap=3.0, ae=40.0, kc=2000.0, eta=0.85,
            P_rated=15.0, n_base=1500.0, drag_a=0.10, drag_b=0.10, P_aux=0.30):
    """Sandvik-style net cutting power and torque, plus an illustrative spindle-drive model.

    shaft power   = cutting power + bearing/seal drag (drag_a + drag_b per 1000 rpm, kW)
    input power   = shaft power / drive-and-motor efficiency + auxiliaries (fans, cooling), kW
    load          = shaft torque / torque available at this speed (one common way to show load;
                    each control defines and scales its load display in its own way)
    """
    vf = fz * z * n                                    # table feed, mm/min
    Pc = ae * ap * vf * kc / 60e6                      # kW, net cutting power at the tool
    Mc = Pc * 30e3 / (np.pi * n)                       # N m, cutting torque
    T_rated = P_rated * 1e3 / (2 * np.pi * n_base / 60)        # N m, below base speed
    T_avail = T_rated if n <= n_base else P_rated * 1e3 / (2 * np.pi * n / 60)
    P_drag = drag_a + drag_b * n / 1000
    P_shaft = Pc + P_drag
    T_shaft = P_shaft * 30e3 / (np.pi * n)
    P_in = P_shaft / eta + P_aux
    return dict(vf=vf, Q=ap * ae * vf / 1000, Pc=Pc, Mc=Mc, T_avail=T_avail, T_shaft=T_shaft,
                P_drag=P_drag, P_shaft=P_shaft, P_in=P_in, load=100 * T_shaft / T_avail,
                cut_share=Pc / P_in)


if __name__ == "__main__":
    print("PART 1 · Following error on a straight move at 2000 mm/min (33.3 mm/s), Kv = 30 1/s, tau_v = 4 ms")
    dt = 2e-4
    t = np.arange(0, 1.0, dt)
    v = np.where(t < 0.05, 0.0, 2000 / 60.0)
    x = np.concatenate([[0.0], np.cumsum(v)[:-1]]) * dt   # reference position at the start of each sample
    for kff in (0.0, 0.8, 1.0):
        xa = axis_run(x, v, dt, kff=kff)
        e = (x - xa)[-1] * 1000
        print(f"  feedforward {kff:.1f}: steady following error {e:8.1f} um"
              + (f"   (simple P-loop result v/Kv = {2000/60/30*1000:.0f} um)" if kff == 0 else ""))

    print("\nPART 2 · Circle tests, R = 25 mm, 2000 mm/min, counter-clockwise (ballbar-style)")
    w = (2000 / 60) / 25
    Kv, tau = 30.0, 0.004
    G = Kv / np.sqrt((Kv - tau * w * w) ** 2 + w ** 2)
    cases = [
        ("matched axes, no feedforward", {}, {}),
        ("matched axes, feedforward 1.0", {"kff": 1.0}, {"kff": 1.0}),
        ("Y gain 5% low, no feedforward", {}, {"Kv": 28.5}),
        ("Y gain 5% low, feedforward 1.0", {"kff": 1.0}, {"kff": 1.0, "Kv": 28.5}),
        ("X backlash 10 um, no compensation, ff 1.0", {"kff": 1.0, "backlash": 0.010}, {"kff": 1.0}),
        ("X backlash 10 um, compensation 10 um, ff 1.0", {"kff": 1.0, "backlash": 0.010, "comp": 0.010}, {"kff": 1.0}),
        ("X backlash 14 um, compensation 10 um, ff 1.0", {"kff": 1.0, "backlash": 0.014, "comp": 0.010}, {"kff": 1.0}),
        ("X backlash 10 um, linear scale (closed), ff 1.0", {"kff": 1.0, "backlash": 0.010, "closed": True}, {"kff": 1.0}),
        ("X screw +5 K, semi-closed, ff 1.0", {"kff": 1.0, "dT": 5.0}, {"kff": 1.0}),
        ("X screw +5 K, linear scale, ff 1.0", {"kff": 1.0, "dT": 5.0, "closed": True}, {"kff": 1.0}),
    ]
    for name, X, Y in cases:
        r = circle_test(X=X, Y=Y)
        cxu, cyu = r["centre_xy_um"]
        print(f"  {name:<50s} size {r['mean_radius_um']:+7.2f} um · circularity {r['circularity_um']:6.2f} um"
              f" · centre shift x {cxu:+6.2f} y {cyu:+6.2f} um")
    Gff = np.hypot(Kv, w) / np.hypot(Kv - tau * w * w, w)
    print(f"  check: frequency response predicts size {25*(G-1)*1000:+.2f} um without feedforward, {25*(Gff-1)*1000:+.2f} um with full feedforward")
    dphi = w / 28.5 - w / 30.0
    print(f"  check: 5% gain mismatch -> lag difference {dphi*1000:.2f} mrad -> ellipse of about R*dphi = {25*dphi*1000:.0f} um peak-to-valley")

    print("\nPART 3 · Ballscrew growth: where along the screw you are matters (semi-closed loop)")
    for dT in (1.0, 5.0):
        for xpos in (0.0, 300.0, 600.0):
            print(f"  dT {dT:.0f} K, slide {xpos:3.0f} mm from the fixed bearing: error {ALPHA_STEEL*dT*xpos*1000:6.1f} um")

    print("\nPART 4 · Spindle: cutting power, torque and what the drive sees (illustrative 15 kW spindle, base speed 1500 rpm)")
    rows = [
        ("face mill roughing, 1000 rpm", spindle(1000)),
        ("same cut, 250 rpm, fz 0.6 (same table feed)", spindle(250, fz=0.6)),
        ("finishing pass, 8000 rpm, ap 0.3, ae 10, fz 0.05", spindle(8000, D=20, z=4, fz=0.05, ap=0.3, ae=10.0)),
    ]
    for name, s in rows:
        print(f"  {name:<48s} vf {s['vf']:5.0f} mm/min · Pc {s['Pc']:5.2f} kW · cutting torque {s['Mc']:6.1f} N m"
              f" · shaft torque {s['T_shaft']:6.1f} of {s['T_avail']:5.1f} N m available · load {s['load']:5.1f}%"
              f" · input {s['P_in']:5.2f} kW · cutting share of input {s['cut_share']:.0%}")

    print("\nPART 5 · Three different causes, one power reading")
    base = spindle(1000)
    for name, s in (("tool wear: kc x1.25", spindle(1000, kc=2500)),
                    ("harder lot: kc x1.25", spindle(1000, kc=2500)),
                    ("more stock: ae x1.25", spindle(1000, ae=50.0)),
                    ("faster feed: fz x1.25", spindle(1000, fz=0.1875))):
        print(f"  {name:<24s} Pc {s['Pc']:.2f} kW (base {base['Pc']:.2f}) · input {s['P_in']:.2f} kW")

    f0 = spindle(8000, D=20, z=4, fz=0.05, ap=0.3, ae=10.0)
    f1 = spindle(8000, D=20, z=4, fz=0.05, ap=0.3, ae=10.0, kc=3000.0)
    print(f"  finishing pass with cutting force +50% (kc 2000 -> 3000): Pc +{f1['Pc']-f0['Pc']:.2f} kW,"
          f" input +{f1['P_in']-f0['P_in']:.3f} kW = {100*(f1['P_in']-f0['P_in'])/f0['P_in']:.1f}% of {f0['P_in']:.2f} kW"
          " (detectable only if the baseline and the instrument vary less than that)")

    print("\nPART 6 · Separating wear from material by experiment design (simulated parts, seeded)")
    rng = np.random.default_rng(5)

    def campaign(tool_life, hard_ramp, noise=0.02, parts=120, lot_step_at=None):
        k = np.arange(parts)
        since = k % tool_life                         # parts cut by the current tool
        hard = hard_ramp * k / parts                  # slow hardness drift over the campaign
        lot = np.zeros(parts) if lot_step_at is None else (k >= lot_step_at).astype(float)
        ae = rng.normal(40, 2, parts)                 # stock allowance, measured by probing
        logP = (np.log(base["Pc"]) + 0.006 * since + hard + 0.08 * lot
                + np.log(ae / 40) + rng.normal(0, noise, parts))
        cols = [np.ones(parts), since, k / parts, np.log(ae / 40)]
        names = ["intercept", "wear per part", "hardness drift", "log allowance"]
        if lot_step_at is not None:
            cols.append(lot); names.append("lot step")
        A = np.c_[tuple(cols)]
        rank = np.linalg.matrix_rank(A)
        if rank < A.shape[1]:
            return names, None, None, rank
        beta, res, *_ = np.linalg.lstsq(A, logP, rcond=None)
        s2 = np.sum((logP - A @ beta) ** 2) / (parts - A.shape[1])
        cov = s2 * np.linalg.inv(A.T @ A)
        se = np.sqrt(np.diag(cov))
        corr = cov[1, 2] / np.sqrt(cov[1, 1] * cov[2, 2])
        return names, beta, se, corr

    for label, life in (("one tool for all 120 parts (wear and drift both ramp)", 120),
                        ("tool changed every 40 parts", 40)):
        names, b, se, corr = campaign(life, hard_ramp=0.10)
        if b is None:
            print(f"  {label}: NOT identifiable - design matrix rank {corr} < {len(names)};"
                  " 'parts on this tool' and 'campaign drift' are the same column")
            continue
        print(f"  {label}: wear {b[1]*100:+.3f} ± {1.96*se[1]*100:.3f} %/part (true +0.600)"
              f" · drift {b[2]*100:+.1f} ± {1.96*se[2]*100:.1f} % over campaign (true +10.0)"
              f" · correlation of the two estimates {corr:+.2f}")

    # Task 4 extension: one tool for all 120 parts, but now each part's hardness is measured.
    def one_tool(hard_index, beta_h=1.0, noise=0.02, parts=120):
        """hard_index: measured hardness per part, scaled so 1.0 is the campaign's full rise.
        True model: log P = base + 0.006*parts_on_tool + 0.10*beta_h*hard_index + log(ae/40) + noise."""
        k = np.arange(parts)
        ae = rng.normal(40, 2, parts)
        logP = (np.log(base["Pc"]) + 0.006 * k + 0.10 * beta_h * hard_index
                + np.log(ae / 40) + rng.normal(0, noise, parts))
        return k, ae, logP

    def fit(cols, y):
        A = np.c_[tuple(cols)]
        rank = np.linalg.matrix_rank(A)
        if rank < A.shape[1]:
            return rank, A.shape[1], None, None
        b, *_ = np.linalg.lstsq(A, y, rcond=None)
        s2 = np.sum((y - A @ b) ** 2) / (len(y) - A.shape[1])
        se = np.sqrt(np.diag(s2 * np.linalg.inv(A.T @ A)))
        return rank, A.shape[1], b, se

    print("  one tool for all 120 parts, hardness now MEASURED on every part:")
    ramp = np.arange(120) / 120                       # hardness rises steadily through the campaign
    k, ae, y = one_tool(ramp)
    r, c, b, se = fit([np.ones(120), k, ramp, np.log(ae / 40)], y)
    print(f"    (a) measured hardness as a column, hardness still rising in step with tool age: rank {r} < {c}"
          " - a perfectly measured collinear column does not help")
    meas = ramp + rng.normal(0, 0.002, 120)           # tiny measurement noise breaks exact rank, not the problem
    r, c, b, se = fit([np.ones(120), k, meas, np.log(ae / 40)], y)
    print(f"    (a') same with 0.2% measurement noise: rank {r} = {c} numerically, but wear"
          f" {b[1]*100:+.2f} ± {1.96*se[1]*100:.2f} %/part (true +0.600) - noise is not information")
    r, c, b, se = fit([np.ones(120), k, np.log(ae / 40)], y - 0.10 * ramp)
    print(f"    (b) hardness effect calibrated separately (known +0.10 in log power per unit), subtracted first:"
          f" wear {b[1]*100:+.3f} ± {1.96*se[1]*100:.3f} %/part (true +0.600)")
    shuffled = rng.permutation(np.repeat(np.linspace(0, 1, 6), 20))  # 6 lots, run in mixed order
    k, ae, y = one_tool(shuffled)
    r, c, b, se = fit([np.ones(120), k, shuffled, np.log(ae / 40)], y)
    print(f"    (c) hardness varies independently of tool age (6 lots in mixed order): rank {r} = {c};"
          f" wear {b[1]*100:+.3f} ± {1.96*se[1]*100:.3f} %/part (true +0.600)"
          f" · hardness effect {b[2]*100:+.1f} ± {1.96*se[2]*100:.1f} % per unit (true +10.0)")
