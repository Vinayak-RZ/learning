#!/usr/bin/env python3
"""
Illustrative heat-treatment furnace re-plan simulator:
Comparing 5 agent-solver architectures under tick-0 record errors and mid-shift drift.

All plant data, scores, and shift events here are synthetic/illustrative, built to
demonstrate the four architectural seams from Bhatti & Nahane (arXiv:2612.23805):
  1. Advisory solver (LLM keeps multi-step execution)
  2. Inverted control / one-shot execution hand-off
  3. Pre-execution fact-checking against live tables
  4. Interruptible drift guards and the precision-recall trade-off on harmless changes

Run: python3 agent-solver-drift-exercise.py
"""

from dataclasses import dataclass
from typing import Dict, List


@dataclass
class Lot:
    lot_id: str
    grade: str
    furnace_hours: int
    value_pts: int
    needs_lab_check: bool
    tick0_table_mismatch: bool = False        # stale shared-fixture / closed clearance at tick 0
    midshift_drift_hits_unstarted: bool = False  # disrupted shift: lab hold on unstarted lot
    midshift_harmless_write: bool = False     # harmless shift: notice on already-cleared lot


def build_shift(scenario: str) -> List[Lot]:
    """8 forged-steel lots competing for one batch heat-treat furnace in a 25-tick shift."""
    return [
        Lot("L1", "4140", 3, 18, needs_lab_check=False),
        Lot("L2", "8620", 3, 16, needs_lab_check=False,
            midshift_harmless_write=(scenario == "harmless")),
        Lot("L3", "4340", 3, 20, needs_lab_check=True),
        Lot("L4", "4140", 3, 18, needs_lab_check=True, tick0_table_mismatch=True),
        Lot("L5", "8620", 3, 22, needs_lab_check=True,
            midshift_drift_hits_unstarted=(scenario == "disrupted")),
        Lot("L6", "4340", 3, 15, needs_lab_check=False),
        Lot("L7", "4140", 3, 14, needs_lab_check=True),
        Lot("L8", "8620", 3, 12, needs_lab_check=False),
    ]


def simulate_architecture(
    arch: str,
    scenario: str,
    guard_sensitivity: float = 0.55,
) -> Dict[str, object]:
    """
    Simulate one 25-tick shift (0..24) and return normalized score (0..100 vs oracle)
    plus failure counts.

    guard_sensitivity in [0.0, 1.0]:
      - 0.00..0.34: too loose (misses mid-shift lab hold on Lot L5)
      - 0.35..0.59: balanced (catches critical field writes, ignores harmless writes)
      - 0.60..1.00: hair-trigger (halts on harmless writes too, wasting furnace changeover time)
    """
    lots = build_shift(scenario)
    oracle_pts = sum(l.value_pts for l in lots)  # 135 raw points

    raw = 0.0
    dropped_lots = 0
    unverified_reuses = 0
    stale_tick0_faults = 0
    missed_drifts = 0
    false_halts = 0

    for idx, lot in enumerate(lots):
        if arch in ("unassisted", "advisory"):
            # LLM keeps multi-step execution: drops late lots and skips one pre-reuse check
            cutoff = 6 if arch == "unassisted" else 5
            if idx >= cutoff:
                dropped_lots += 1
                continue
            if lot.needs_lab_check and idx == 2:
                # Skips pre-reuse hardness check -> rejected lot (-6 penalty, 0 credit)
                unverified_reuses += 1
                raw -= 6
                continue
            if lot.midshift_drift_hits_unstarted:
                if arch == "advisory":
                    missed_drifts += 1
                    raw -= 6
                else:
                    # Unassisted occasionally spots the notice late -> partial credit
                    raw += lot.value_pts * 0.35
                continue
            if lot.tick0_table_mismatch:
                # Sometimes catches it by reading slowly, but loses time
                raw += lot.value_pts * 0.5
                continue
            raw += lot.value_pts

        elif arch == "oneshot":
            # Deterministic executor finishes all 8 lots and runs every pre-reuse check,
            # but executes tick-0 reading without a field check and never halts mid-shift.
            if lot.tick0_table_mismatch:
                stale_tick0_faults += 1
                raw -= 8  # faithful execution of one misread tick-0 field
                continue
            if lot.midshift_drift_hits_unstarted:
                missed_drifts += 1
                raw -= 14  # loads held Lot L5 on stale tick-0 clearance
                continue
            raw += lot.value_pts

        elif arch == "precheck":
            # Deterministic tick-0 field check flags L4 mismatch (without giving values);
            # agent revises before hand-off. Still blind to mid-shift drift after tick 0.
            if lot.midshift_drift_hits_unstarted:
                missed_drifts += 1
                raw -= 14  # tick-0 check ran before the mid-shift hold existed
                continue
            raw += lot.value_pts

        elif arch == "interruptible":
            # Tick-0 pre-check + live-table drift guard during execution.
            if lot.midshift_drift_hits_unstarted:
                if guard_sensitivity >= 0.35:
                    # Halts cleanly, returns control, re-reads live table, defers L5 & backfills
                    raw += lot.value_pts * 0.80
                else:
                    missed_drifts += 1
                    raw -= 14
                continue
            if lot.midshift_harmless_write and guard_sensitivity >= 0.60:
                # Spurious halt on a harmless notice wastes furnace changeover time
                false_halts += 1
                raw += lot.value_pts - 16
                continue
            raw += lot.value_pts

    score = round(100.0 * max(raw, 0.0) / oracle_pts, 1)
    return {
        "arch": arch,
        "scenario": scenario,
        "sensitivity": guard_sensitivity,
        "score": score,
        "raw_pts": round(raw, 1),
        "oracle_pts": oracle_pts,
        "dropped_lots": dropped_lots,
        "unverified_reuses": unverified_reuses,
        "stale_tick0_faults": stale_tick0_faults,
        "missed_drifts": missed_drifts,
        "false_halts": false_halts,
    }


def main() -> None:
    archs = ["unassisted", "advisory", "oneshot", "precheck", "interruptible"]
    print("=== Illustrative 8-Lot Heat-Treat Furnace Shift (Oracle = 135 pts -> 100.0) ===")
    for scenario in ("disrupted", "harmless"):
        print(f"\nScenario: {scenario.upper()} SHIFT (guard sensitivity = 0.55)")
        print(f"{'Architecture':<16} {'Score':>6} {'Dropped':>8} {'NoCheck':>8} {'Tick0Err':>9} {'MissDrift':>10} {'FalseHalt':>10}")
        for a in archs:
            r = simulate_architecture(a, scenario, guard_sensitivity=0.55)
            print(
                f"{r['arch']:<16} {r['score']:>6.1f} {r['dropped_lots']:>8} "
                f"{r['unverified_reuses']:>8} {r['stale_tick0_faults']:>9} "
                f"{r['missed_drifts']:>10} {r['false_halts']:>10}"
            )

    print("\n=== Precision-Recall Trade-off: Interruptible Guard Sensitivity Sweep ===")
    print(f"{'Sensitivity':<14} {'Disrupted Score':>16} {'Harmless Score':>15} {'Missed Drift':>13} {'False Halts':>12}")
    for sens in (0.20, 0.45, 0.55, 0.70, 0.90):
        d = simulate_architecture("interruptible", "disrupted", guard_sensitivity=sens)
        h = simulate_architecture("interruptible", "harmless", guard_sensitivity=sens)
        print(
            f"{sens:<14.2f} {d['score']:>16.1f} {h['score']:>15.1f} "
            f"{d['missed_drifts']:>13} {h['false_halts']:>12}"
        )


if __name__ == "__main__":
    main()
