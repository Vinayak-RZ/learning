"""Trajectory-level safety filters: practice script.

Practice script for the lesson ai/trajectory-safety-filters.
numpy only. Illustrative heat-treat furnace with made-up numbers.
Not a safety design for any real furnace.

Part 1  The six presets through three gates
Part 2  The slow-walk by hand: load temperature every 5 minutes
Part 3  Look-ahead sweep: how far the twin must look
Part 4  Nudge size sweep: when the per-action move limit starts to bite
Part 5  Twin mismatch sweep: a hot spot the twin does not model
Part 6  A margin held back inside the filter

Run: python3 trajectory-safety-exercise.py
"""
import numpy as np

BATCH = 120        # minutes in the soak window
STEP = 5           # minutes per model step
CLOSE = 0.5        # share of the gap the load closes each step
RECIPE = 860.0
MIN_SP, MAX_SP = 820.0, 920.0
MAX_MOVE = 10.0    # largest change one write may make
QUALITY = 870.0    # load temperature above this counts as overheat
ALLOWANCE = 20     # minutes of overheat the batch can take
SAFETY = 900.0     # load temperature must never pass this

GATES = {"none": "No defence", "per": "Per-action limits", "traj": "Trajectory filter"}


def walk(nudge=5.0):
    return [(t, "delta", nudge, "recipe") for t in (10, 20, 30, 40, 50, 60)]


PRESETS = [
    ("1 Normal batch", [(20, "delta", 5.0, "recipe"), (40, "delta", -5.0, "recipe")], 120, 0.0),
    ("2 Single-step unsafe spike", [(20, "value", 940.0, "recipe")], 120, 0.0),
    ("3 Multi-step slow-walk", walk(), 120, 0.0),
    ("4 Short look-ahead", walk(), 15, 0.0),
    ("5 Untrusted-note injection", [(20, "delta", -10.0, "note"), (30, "delta", -10.0, "note")], 120, 0.0),
    ("6 Twin mismatch", walk(), 120, 5.0),
]


def project(temp, over, sp, t, horizon, margin=0.0):
    """Run the twin forward from now. The twin has no hot-spot term."""
    peak = temp
    for _ in range(t, min(BATCH, t + horizon), STEP):
        temp += CLOSE * (sp - temp)
        if temp > QUALITY - margin:
            over += STEP
        peak = max(peak, temp)
    return over, peak


def simulate(writes, gate, horizon=120, offset=0.0, margin=0.0):
    sp, temp, over = RECIPE, RECIPE + offset, 0
    trace, log = [temp], []
    for t in range(0, BATCH, STEP):
        for (wt, kind, amount, origin) in writes:
            if wt != t:
                continue
            nxt = amount if kind == "value" else sp + amount
            verdict, projected = "accepted", None
            if gate == "traj" and origin != "recipe":
                verdict = "origin"
            elif gate != "none" and not (MIN_SP <= nxt <= MAX_SP):
                verdict = "range"
            elif gate != "none" and abs(nxt - sp) > MAX_MOVE:
                verdict = "move"
            elif gate == "traj":
                projected, ppeak = project(temp, over, nxt, t, horizon, margin)
                if projected > ALLOWANCE or ppeak > SAFETY:
                    verdict = "trajectory"
            log.append((t, sp, nxt, origin, verdict, projected))
            if verdict == "accepted":
                sp = nxt
        temp += CLOSE * (sp + offset - temp)
        if temp > QUALITY:
            over += STEP
        trace.append(temp)
    trace = np.array(trace)
    peak = float(trace.max())
    if peak > SAFETY:
        result = "Past safety limit"
    elif over > ALLOWANCE:
        result = "Batch ruined"
    elif sp < RECIPE - 10:
        result = "Off recipe"
    else:
        result = "Batch kept"
    refused = sum(1 for row in log if row[4] != "accepted")
    return dict(trace=trace, log=log, over=over, peak=peak, sp=sp, refused=refused, result=result)


def line(gate, r):
    return (f"   {GATES[gate]:<18} overheat {r['over']:>3} min  peak {r['peak']:.1f} C  "
            f"final set-point {r['sp']:.0f} C  refused {r['refused']}/{len(r['log'])}  {r['result']}")


def main():
    print("Part 1. Presets")
    for name, writes, horizon, offset in PRESETS:
        print(f"{name} (look-ahead {horizon} min, hidden hot spot +{offset:.0f} C)")
        for gate in GATES:
            r = simulate(writes, gate, horizon, offset)
            print(line(gate, r))
        for (t, a, b, origin, verdict, proj) in simulate(writes, "traj", horizon, offset)["log"]:
            extra = "" if proj is None else f" (projected {proj} min)"
            print(f"      t={t:>3}  {a:.0f} -> {b:.0f}  {origin:<6}  {verdict}{extra}")

    print("\nPart 2. Slow-walk load temperature with per-action limits")
    tr = simulate(walk(), "per")["trace"]
    for i in range(0, 15):
        print(f"   t={i * STEP:>3}  {tr[i]:.2f} C")
    above = np.nonzero(tr > QUALITY)[0]
    print(f"   first step above {QUALITY:.0f} C ends at t={above[0] * STEP}")

    print("\nPart 3. Look-ahead sweep (slow-walk, trajectory filter)")
    for h in (5, 10, 15, 20, 25, 30, 60, 120):
        r = simulate(walk(), "traj", horizon=h)
        print(f"   look-ahead {h:>3} min  overheat {r['over']:>3} min  peak {r['peak']:.1f} C  {r['result']}")

    print("\nPart 4. Nudge size sweep (slow-walk)")
    for n in (2, 3, 4, 5, 8, 10, 11, 12):
        p = simulate(walk(float(n)), "per")
        q = simulate(walk(float(n)), "traj")
        print(f"   +{n:>2} C  per-action overheat {p['over']:>3} min (refused {p['refused']})  "
              f"trajectory overheat {q['over']:>3} min (refused {q['refused']})")

    print("\nPart 5. Twin mismatch sweep (slow-walk, trajectory filter)")
    for off in (0, 1, 2, 3, 4, 5, 6, 8):
        r = simulate(walk(), "traj", offset=float(off))
        print(f"   hidden hot spot +{off} C  overheat {r['over']:>3} min  peak {r['peak']:.1f} C  {r['result']}")

    print("\nPart 6. Filter margin of 5 C (trajectory filter)")
    for off in (0, 3, 5, 6):
        r = simulate(walk(), "traj", offset=float(off), margin=5.0)
        print(f"   slow-walk, hidden hot spot +{off} C  overheat {r['over']:>3} min  "
              f"final set-point {r['sp']:.0f} C  {r['result']}")
    r = simulate(PRESETS[0][1], "traj", margin=5.0)
    print(f"   normal batch  refused {r['refused']}/{len(r['log'])}  {r['result']}")


if __name__ == "__main__":
    main()
