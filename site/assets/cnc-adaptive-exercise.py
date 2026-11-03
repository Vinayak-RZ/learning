"""CNC adaptive feed-override practice set.

Toy spindle-load plant + proportional feed-override loop.
Numbers are from this simulation only — not plant measurements.
Run: python3 cnc-adaptive-exercise.py
"""
from __future__ import annotations

import math

# --- plant: engagement(t) drives demanded load; FO scales instantaneous load ---
# engagement in [0, 1]; material hardness multiplier; wear slowly raises load

FO_MIN, FO_MAX = 30.0, 150.0
TARGET = 80.0          # % spindle load setpoint
K_LOAD = 1.15          # load ≈ K_LOAD * engagement * hardness * wear * (fo/100) * 100
GAIN = 0.45            # FO step gain toward target
DT = 0.05              # s
EXTREME = 118.0        # % — feed hold when exceeded


def engagement_profile(kind: str, t: float) -> float:
    """Piecewise engagement for guided cases."""
    if kind == "air_then_cut":
        if t < 1.0:
            return 0.02
        if t < 1.4:
            return 0.02 + 0.85 * (t - 1.0) / 0.4
        if t < 4.0:
            return 0.87
        if t < 5.0:
            return 0.87 - 0.5 * (t - 4.0)
        return 0.37
    if kind == "hard_skin":
        if t < 0.8:
            return 0.78  # casting skin / hard entry
        if t < 3.5:
            return 0.52
        return 0.38
    if kind == "light_finish":
        return 0.22 + 0.05 * math.sin(2.2 * t)
    if kind == "breakage":
        if t < 2.0:
            return 0.60
        if t < 2.15:
            return 0.60 + 2.2 * (t - 2.0) / 0.15  # sudden spike
        return 0.05  # air after break
    return 0.5


def simulate(kind: str, target: float = TARGET, fo_min: float = FO_MIN, fo_max: float = FO_MAX,
             hardness: float = 1.0, wear: float = 1.0, gain: float = GAIN, T: float = 6.0):
    n = int(T / DT) + 1
    fo = 100.0
    held = False
    loads, fos, eng = [], [], []
    t_hold = None
    for i in range(n):
        t = i * DT
        e = engagement_profile(kind, t)
        if held:
            fo = 0.0
            load = 0.0
        else:
            load = K_LOAD * e * hardness * wear * (fo / 100.0) * 100.0
            if load >= EXTREME:
                held = True
                t_hold = t
                fo = 0.0
                load = 0.0
            else:
                # proportional move toward target (clip next step)
                if load > 1e-6:
                    fo_cmd = fo + gain * (target - load)
                else:
                    fo_cmd = fo + gain * 8.0  # climb out of air cut
                fo = max(fo_min, min(fo_max, fo_cmd))
                load = K_LOAD * e * hardness * wear * (fo / 100.0) * 100.0
        loads.append(load)
        fos.append(fo)
        eng.append(e)
    mean_load = sum(loads) / len(loads)
    mean_fo = sum(fos) / len(fos)
    peak = max(loads)
    time_in_band = sum(1 for L in loads if abs(L - target) <= 8) / len(loads)
    return {
        "kind": kind, "mean_load": mean_load, "mean_fo": mean_fo, "peak": peak,
        "time_in_band": time_in_band, "held": held, "t_hold": t_hold,
        "fo_end": fos[-1], "loads": loads, "fos": fos, "eng": eng,
    }


def cycle_time_proxy(res) -> float:
    """Rough proxy: higher mean FO → shorter cycle (inverse of mean FO / 100)."""
    m = max(1.0, res["mean_fo"])
    return 100.0 / m


if __name__ == "__main__":
    print("CNC adaptive feed-override — practice set (simulation only)\n")

    # Part 1: air cut then heavy engagement, default limits
    r1 = simulate("air_then_cut")
    print("Part 1 · Air cut → engagement (target 80%, FO 30–150%)")
    print(f"  mean load {r1['mean_load']:.1f}% · mean FO {r1['mean_fo']:.1f}% · peak {r1['peak']:.1f}%")
    print(f"  fraction of time |load−target|≤8%: {100*r1['time_in_band']:.0f}% · FO end {r1['fo_end']:.0f}%")
    print(f"  cycle-time proxy (100/mean FO): {cycle_time_proxy(r1):.2f} (lower is faster)")

    # Part 2: hard entry with FO locked at 100% vs adaptive
    fo = 100.0
    loads = []
    for i in range(int(6 / DT) + 1):
        e = engagement_profile("hard_skin", i * DT)
        loads.append(K_LOAD * e * 1.08 * 1.12 * (fo / 100.0) * 100.0)
    peak_fixed = max(loads)
    mean_fixed = sum(loads) / len(loads)
    r2a = simulate("hard_skin", wear=1.12, hardness=1.08)
    print("\nPart 2 · Hard skin, FO locked at 100% vs adaptive (same hardness/wear)")
    print(f"  fixed: mean load {mean_fixed:.1f}% · peak {peak_fixed:.1f}%")
    print(f"  adaptive: mean load {r2a['mean_load']:.1f}% · peak {r2a['peak']:.1f}% · mean FO {r2a['mean_fo']:.1f}%")
    print(f"  adaptive lowers FO under the hard entry; fixed sits at the programmed load")

    # Part 3: hard skin + worn tool — FO drops on entry, climbs as engagement eases
    r3 = simulate("hard_skin", wear=1.12, hardness=1.08)
    # FO at first heavy sample (t≈0.2 s)
    i_heavy = int(0.2 / DT)
    i_late = int(5.0 / DT)
    print("\nPart 3 · Hard skin entry, wear×1.12, hardness×1.08")
    print(f"  FO at t=0.2s {r3['fos'][i_heavy]:.0f}% · FO at t=5s {r3['fos'][i_late]:.0f}% · mean FO {r3['mean_fo']:.1f}%")
    print(f"  peak load {r3['peak']:.1f}% — FO falls while engagement is high, then climbs")

    # Part 4: breakage → extreme → feed hold
    r4 = simulate("breakage")
    print("\nPart 4 · Sudden breakage spike (extreme ≥ 118%)")
    print(f"  feed hold fired: {r4['held']} at t={r4['t_hold']:.2f}s · FO after hold {r4['fo_end']:.0f}%")

    # Part 5: light finish — FO climbs toward max
    r5 = simulate("light_finish", target=70.0)
    print("\nPart 5 · Light finish, target 70%")
    print(f"  mean FO {r5['mean_fo']:.1f}% · FO end {r5['fo_end']:.0f}% (climbs when load is low)")

    print("\nHand check (one step): engagement 0.9, FO 100%, hardness=wear=1")
    print(f"  load = {K_LOAD * 0.9 * 100:.1f}% ; next FO ≈ {max(FO_MIN, min(FO_MAX, 100 + GAIN * (TARGET - K_LOAD * 0.9 * 100))):.1f}%")
