"""Forking paths vs a pre-committed, host-governed tool batch.

Companion to the lesson "Governed investigation agents". Only numpy.
Everything here is a made-up toy, not data from the Agentic4PDM paper.

The claim under test: "the low case depth on this batch was caused by CP-probe
drift". Either that is true, or the real cause was a quench delay (which also
lowers effective case depth, because it is measured as depth to a hardness).

Three ways to investigate:
  forking   call tools one at a time, stop as soon as one agrees (budget = max calls)
  vote      declare, commit to 3 tools from the whole library before seeing
            any result, confirm if at least 2 of the 3 agree
  host      declare a "which fault" question; the host offers only tools whose
            card allows a fault-type claim; commit to 3 of those; confirm only
            if a corroborative (reference-checked) packet agrees and no
            corroborative packet disagrees. Advisory packets cannot decide.

Run:  python3 governed-agent-exercise.py
"""
import numpy as np

SEED = 7
N_CASES = 20_000
BATCH = 3
BUDGETS = (1, 2, 3, 5, 8)   # forking agent's maximum number of calls
SCOPE_FILTER = True         # host offers only cards allowed to name a fault type
USE_ROLES = True            # False: every packet counts as corroborative

# name, card scope, role after the reference preflight,
# P(agree with "probe drift" | truth = probe drift), P(agree | truth = quench delay)
TOOLS = [
    ("CP mean shift, regime-matched", "type", "corroborative", 0.75, 0.08),
    ("Gas-flow variance shift", "type", "advisory", 0.50, 0.25),
    ("Probe vs IR CO2 correlation break", "type", "corroborative", 0.80, 0.06),
    ("T2 over limit", "exists", "corroborative", 0.80, 0.70),
    ("SPE over limit", "exists", "corroborative", 0.75, 0.70),
    ("Autoencoder residual", "exists", "advisory", 0.70, 0.65),
    ("Mean shift, pooled baseline", "type", "advisory", 0.60, 0.35),
    ("CP slope over the cycle", "type", "advisory", 0.45, 0.25),
]
P = {"probe": np.array([t[3] for t in TOOLS]), "quench": np.array([t[4] for t in TOOLS])}
TYPE_IDX = np.array([i for i, t in enumerate(TOOLS) if t[1] == "type" or not SCOPE_FILTER])
CORR = np.array([t[2] == "corroborative" or not USE_ROLES for t in TOOLS])


def forking(rng, truth, budget):
    """Re-parameterised calls: each call is a random tool, results independent."""
    tools = rng.integers(0, len(TOOLS), size=(N_CASES, budget))
    agree = rng.random((N_CASES, budget)) < P[truth][tools]
    return agree.any(axis=1).mean(), 0.0


def batch(rng, pool, n):
    """n distinct tools per case, drawn from pool before any result is seen."""
    keys = rng.random((N_CASES, len(pool)))
    return pool[np.argsort(keys, axis=1)[:, :n]]


def vote(rng, truth):
    tools = batch(rng, np.arange(len(TOOLS)), BATCH)
    agree = rng.random(tools.shape) < P[truth][tools]
    return (agree.sum(axis=1) >= 2).mean(), 0.0


def host(rng, truth):
    tools = batch(rng, TYPE_IDX, BATCH)
    agree = rng.random(tools.shape) < P[truth][tools]
    corr = CORR[tools]
    c_yes = (agree & corr).any(axis=1)
    c_no = (~agree & corr).any(axis=1)
    confirmed = c_yes & ~c_no
    review = ~corr.any(axis=1) | (c_yes & c_no)  # no checked evidence, or checked evidence conflicts
    return confirmed.mean(), review.mean()


def main():
    rng = np.random.default_rng(SEED)

    print("1) Plain multiple comparisons: 10 weak tools, each wrongly agrees 10% of the time")
    for n in (1, 3, 5, 10):
        sim = (rng.random((N_CASES, n)) < 0.10).any(axis=1).mean()
        print(f"   {n:2d} calls, stop at first agreement: P(false confirmation) = "
              f"{sim:.3f} (exact 1 - 0.9^{n} = {1 - 0.9 ** n:.3f})")

    print("\n2) Furnace tool library, claim = 'probe drift caused the low case depth'")
    print("   strategy               false conf.   true conf.   sent to review   worth of a")
    print("                          (if quench)   (if probe)   (quench/probe)   'confirmed'")
    rows = []
    for b in BUDGETS:
        f, _ = forking(rng, "quench", b)
        t, _ = forking(rng, "probe", b)
        rows.append((f"forking, budget {b}", f, t, "-"))
    f, _ = vote(rng, "quench"); t, _ = vote(rng, "probe")
    rows.append(("commit 3, vote", f, t, "-"))
    f, rq = host(rng, "quench"); t, rp = host(rng, "probe")
    rows.append(("commit 3, host roles", f, t, f"{rq:.2f}/{rp:.2f}"))
    for name, f, t, r in rows:
        print(f"   {name:22s} {f:11.3f} {t:12.3f} {r:>16s} {t / f:10.1f}x")

    print("\n   'Worth of a confirmed' = true-confirmation rate / false-confirmation rate:")
    print("   how many times likelier a 'confirmed' is when the claim is true than when it is false.")


if __name__ == "__main__":
    main()
