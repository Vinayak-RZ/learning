"""Exercise: regime-conditioned evidence tools for a root-cause agent.

Companion to the lesson "Root-cause agents that only rank what the data proves"
(site/topics/manufacturing/evidence-grounded-rca-agents.html, downloadable from that page).

ALL DATA HERE IS SYNTHETIC AND ILLUSTRATIVE. It is a toy gas-carburising
furnace with made-up numbers, not measurements from any real furnace.

What you build (the deterministic layer an LLM agent would call as tools):
  1. match_regime      - pick the normal baseline whose setpoints are nearest
  2. shift_scores      - signed mean and variance z-scores vs that baseline
  3. correlation_breaks- pairs whose correlation moved beyond their normal 99th pct
  4. hypothesis_table  - a tiny rule-based ranker standing in for the LLM,
                         with "normal" as an allowed answer

Run:  python3 rca-evidence-tools.py      (needs only numpy)
"""
import numpy as np

VARS = ["temp_C", "cp_probe_pct", "gas_flow_m3h", "co2_ir_pct", "heater_kW"]
T = 60  # samples per window (one per minute, say)

# Two operating regimes defined by setpoints: (temperature setpoint, CP setpoint)
REGIMES = {"boost_930C_1.10CP": (930.0, 1.10), "diffuse_880C_0.80CP": (880.0, 0.80)}


SEVERITY = 0.3  # early-stage faults: small compared with the gap between regimes


def simulate_window(rng, temp_sp, cp_sp, fault="normal", severity=SEVERITY):
    """One T x 5 window from a toy furnace. Fault physics is deliberately simple."""
    t = np.arange(T)
    drive = rng.normal(0, 1, T).cumsum() * 0.05      # slow shared wander
    hot = (temp_sp - 880) / 50                       # 0 in diffuse, 1 in boost
    noise = 1.0 + 1.5 * hot                          # hotter step is naturally noisier
    temp = temp_sp + 1.5 * noise * rng.normal(0, 1, T)
    heater = 60 + 0.4 * (temp_sp - 880) + 2.0 * rng.normal(0, 1, T)
    true_cp = cp_sp + 0.015 * drive + 0.01 * noise * rng.normal(0, 1, T)
    gas = 2.0 + 3.0 * (cp_sp - 0.8) + 0.05 * noise * rng.normal(0, 1, T)
    probe_bias = np.zeros(T)

    if fault == "probe_drift":            # probe reads low -> loop adds gas -> real CP rises
        probe_bias = -0.08 * severity * t / T
        true_cp = true_cp - probe_bias      # loop holds the *probe* at setpoint
        gas = gas + 1.2 * severity * t / T
    elif fault == "air_leak":             # oxygen in -> CP knocked down in bursts, loop fights
        bursts = 0.06 * severity * np.abs(rng.normal(0, 1, T))
        true_cp = true_cp - bursts + 0.04 * severity
        gas = gas + 0.6 * severity + 3.0 * bursts
    elif fault == "heater_element":       # one element weak -> other zones work harder, temp wobbles
        heater = heater + 8.0 * severity + 2.5 * severity * rng.normal(0, 1, T)
        temp = temp + 4.0 * severity * rng.normal(0, 1, T)

    cp_probe = true_cp + probe_bias + 0.005 * rng.normal(0, 1, T)
    co2_ir = 0.60 - 0.45 * (true_cp - 0.8) + 0.004 * rng.normal(0, 1, T)  # IR sees the TRUE gas
    return np.column_stack([temp, cp_probe, gas, co2_ir, heater])


# ---------- training: baselines from NORMAL data only ----------
def fit_baselines(rng, n_windows=200):
    base = {}
    for name, (tsp, csp) in REGIMES.items():
        wins = [simulate_window(rng, tsp, csp) for _ in range(n_windows)]
        means = np.array([w.mean(0) for w in wins])
        varis = np.array([w.var(0, ddof=1) for w in wins])
        corrs = np.array([np.corrcoef(w.T) for w in wins])
        allx = np.vstack(wins)
        R = np.corrcoef(allx.T)
        dev = np.abs(corrs - R)                               # normal |deltaR| per pair
        base[name] = dict(
            setpoints=np.array([tsp, csp]),
            mu=allx.mean(0), sigma=allx.std(0, ddof=1),
            # window-level spread of the window mean / variance (what a test window is compared to)
            mean_mu=means.mean(0), mean_sd=means.std(0, ddof=1),
            var_mu=varis.mean(0), var_sd=varis.std(0, ddof=1),
            R=R, dR99=np.quantile(dev, 0.99, axis=0) + 1e-9,
        )
    return base


def pooled_baseline(base):
    """What you get if you ignore regimes: one global baseline from a 50/50 mix of both."""
    names = list(base)
    mu = np.mean([base[n]["mu"] for n in names], 0)
    sigma = np.sqrt(np.mean([base[n]["sigma"] ** 2 + (base[n]["mu"] - mu) ** 2 for n in names], 0))
    vmu = np.mean([base[n]["var_mu"] for n in names], 0)
    vsd = np.sqrt(np.mean([base[n]["var_sd"] ** 2 + (base[n]["var_mu"] - vmu) ** 2 for n in names], 0))
    return dict(mu=mu, sigma=sigma, var_mu=vmu, var_sd=vsd)


# ---------- the tools ----------
def match_regime(base, setpoints):
    sp = np.array(setpoints, float)
    scale = np.std([b["setpoints"] for b in base.values()], 0) + 1e-9
    return min(base, key=lambda n: np.linalg.norm((base[n]["setpoints"] - sp) / scale))


def shift_scores(window, b):
    """Signed z-scores: + means went up, - means went down. Positive var score = noisier.
    Mean score follows AgentRCA Eq. 3: (window mean - regime mean) / regime std."""
    s_mean = (window.mean(0) - b["mu"]) / b["sigma"]
    s_var = (window.var(0, ddof=1) - b["var_mu"]) / b["var_sd"]
    return s_mean, s_var


def correlation_breaks(window, b, top=10):
    R_hat = np.corrcoef(window.T)
    ratio = np.abs(R_hat - b["R"]) / b["dR99"]       # >1 means beyond normal 99th pct
    out = []
    for i in range(len(VARS)):
        for j in range(i + 1, len(VARS)):
            out.append((ratio[i, j], VARS[i], VARS[j], b["R"][i, j], R_hat[i, j]))
    return sorted(out, reverse=True)[:top]


# ---------- stand-in for the LLM: rank hypotheses ONLY from tool outputs ----------
def ev(x, thr=2.0):
    """Turn a z-score into bounded evidence: 0 below noise, up to +2, never runaway."""
    return float(np.clip((x - 1.0) / thr, 0, 2))


def hypothesis_table(s_mean, s_var, breaks):
    z = dict(zip(VARS, s_mean)); v = dict(zip(VARS, s_var))
    br = {(a, c): r for r, a, c, *_ in breaks}
    probe_ir = br.get(("cp_probe_pct", "co2_ir_pct"), 0.0)
    split = ev(probe_ir, 1.0)             # probe and IR analyser stopped agreeing
    scores = {
        # probe drift: loop adds gas, IR sees CO2 fall (real CP up), probe and IR disagree
        "probe_drift": ev(z["gas_flow_m3h"]) + ev(-z["co2_ir_pct"]) + split,
        # air leak: loop adds gas, CP gets noisy, probe and IR still agree
        "air_leak": ev(z["gas_flow_m3h"]) + ev(v["cp_probe_pct"]) - split,
        # weak heater element: heater power up, temperature noisier
        "heater_element": ev(z["heater_kW"]) + ev(v["temp_C"]),
    }
    worst = max(np.max(np.abs(s_mean)), np.max(np.abs(s_var)))
    scores["normal"] = 1.5 - ev(worst)    # "nothing is out of family" is a real answer
    return sorted(scores.items(), key=lambda kv: -kv[1])


def report(title, window, setpoints, base, use_regime=True):
    name = match_regime(base, setpoints)
    b = base[name] if use_regime else pooled_baseline(base)
    s_mean, s_var = shift_scores(window, b)
    breaks = correlation_breaks(window, base[name])   # correlation baseline from matched regime
    table = hypothesis_table(s_mean, s_var, breaks)
    print(f"\n=== {title}  ({'regime ' + name if use_regime else 'POOLED baseline, regimes ignored'})")
    print("  signed mean z :", ", ".join(f"{k}={x:+.1f}" for k, x in zip(VARS, s_mean)))
    print("  variance z    :", ", ".join(f"{k}={x:+.1f}" for k, x in zip(VARS, s_var)))
    for r, a, c, r0, r1 in breaks[:2]:
        print(f"  corr {a}~{c}: normal {r0:+.2f} -> now {r1:+.2f}  ({r:.1f}x the 99th-pct limit)")
    print("  hypothesis table:", " > ".join(f"{h}({s:+.1f})" for h, s in table))
    return table[0][0]


if __name__ == "__main__":
    rng = np.random.default_rng(7)
    base = fit_baselines(rng)
    boost, diffuse = REGIMES["boost_930C_1.10CP"], REGIMES["diffuse_880C_0.80CP"]

    cases = [
        ("normal window, diffuse step", simulate_window(rng, *diffuse), diffuse, "normal"),
        ("probe drift, boost step", simulate_window(rng, *boost, "probe_drift"), boost, "probe_drift"),
        ("air leak, boost step", simulate_window(rng, *boost, "air_leak"), boost, "air_leak"),
        ("weak heater element, diffuse step", simulate_window(rng, *diffuse, "heater_element"), diffuse, "heater_element"),
    ]
    for title, w, sp, truth in cases:
        top = report(title, w, sp, base)
        print(f"  -> top-1: {top}   (truth: {truth})")

    # The regime trap: the same air-leak window, judged against one pooled baseline.
    title, w, sp, truth = cases[2]
    top = report(title, w, sp, base, use_regime=False)
    print(f"  -> top-1: {top}   (truth: {truth})")

    # Small accuracy check over many random windows, with and without regime matching
    print("\n=== 200 random windows per setting")
    for use_regime in (True, False):
        hits = 0; n = 0
        for _ in range(50):
            for fault in ["normal", "probe_drift", "air_leak", "heater_element"]:
                sp = REGIMES[list(REGIMES)[rng.integers(2)]]
                w = simulate_window(rng, *sp, fault)
                name = match_regime(base, sp)
                b = base[name] if use_regime else pooled_baseline(base)
                sm, sv = shift_scores(w, b)
                top = hypothesis_table(sm, sv, correlation_breaks(w, base[name]))[0][0]
                hits += top == fault; n += 1
        print(f"  regime matching {'ON ' if use_regime else 'OFF'}: top-1 {hits}/{n} = {hits/n:.0%}")
    print("\n(Toy numbers. They show the direction of the effect, not AgentRCA's results.)")
