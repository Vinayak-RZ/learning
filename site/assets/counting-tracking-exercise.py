#!/usr/bin/env python3
"""
Lesson 3 practice script: Industrial counting, tracking & cycle-time state machines.
Standard library only. Illustrative synthetic sequences for:
  1. ByteTrack two-stage association under smoke occlusion + two-zone hysteresis & cooldown.
  2. Cycle-time extraction, stoppage filtering (3x median), and EWMA trend.
  3. CIELAB colour-batch classification with glare clipping, white balance, and batch smoothing.
"""

import math
import statistics


def simulate_forging_counter() -> None:
    """
    8 true forged billets ejected down a chute.
    Frames have (t_s, x_pos, conf). Chute spans x in [0, 100]:
      - Naive tripwire at x = 50.0
      - Hysteresis Zone A: x <= 35.0, Zone B: x >= 65.0
      - Physical cooldown: 1.5 s (a 1.5-ton drop hammer cannot forge two pieces faster)
    Two billets suffer brief smoke occlusion (conf drops to 0.28 mid-chute) and
    two billets bounce back across x = 50 before exiting.
    """
    # Each event: (billet_id, [(t_s, x_pos, conf), ...])
    billets = [
        (1, [(1.0, 20, 0.88), (1.1, 45, 0.86), (1.2, 72, 0.90)]),
        # Billet 2 bounces across x=50 twice
        (2, [(5.0, 22, 0.85), (5.1, 52, 0.84), (5.2, 47, 0.82), (5.3, 54, 0.86), (5.4, 75, 0.89)]),
        # Billet 3 passes through smoke: conf drops to 0.28 at x=52
        (3, [(9.2, 18, 0.87), (9.3, 52, 0.28), (9.4, 74, 0.85)]),
        # Billet 4: clean
        (4, [(13.5, 25, 0.91), (13.6, 55, 0.89), (13.7, 78, 0.92)]),
        # Spark burst near x=50 at t=14.0 (not from Zone A, only 1 frame)
        (0, [(14.0, 48, 0.72), (14.1, 53, 0.71)]),
        # Billet 5: bounces across x=50
        (5, [(17.8, 20, 0.88), (17.9, 51, 0.87), (18.0, 49, 0.85), (18.1, 56, 0.88), (18.2, 80, 0.90)]),
        # Billet 6: smoke dip to 0.26
        (6, [(22.0, 24, 0.86), (22.1, 53, 0.26), (22.2, 76, 0.84)]),
        # Billet 7: clean
        (7, [(26.4, 21, 0.90), (26.5, 54, 0.88), (26.6, 79, 0.91)]),
        # Billet 8: clean
        (8, [(30.8, 23, 0.89), (30.9, 52, 0.87), (31.0, 77, 0.90)]),
    ]

    # Method A: Naive 1-pixel tripwire at x=50, single threshold conf >= 0.50
    naive_count = 0
    for _, frames in billets:
        prev_x = None
        for _, x, conf in frames:
            if conf < 0.50:
                prev_x = None  # track breaks on low-confidence smoke frame
                continue
            if prev_x is not None and prev_x < 50 <= x:
                naive_count += 1
            prev_x = x

    # Method B: ByteTrack two-stage (high >= 0.50, low >= 0.15) + Zone A->B hysteresis + 1.5 s cooldown
    robust_count = 0
    last_count_t = -999.0
    count_times = []
    for _, frames in billets:
        seen_a = False
        active_track = False
        age = 0
        for t, x, conf in frames:
            if conf >= 0.50:
                active_track = True
                age += 1
            elif active_track and conf >= 0.15:
                # ByteTrack Stage-2 retains track through brief smoke dip
                age += 1
            else:
                active_track = False
                age = 0
                continue
            if x <= 35:
                seen_a = True
            if seen_a and x >= 65 and age >= 3 and (t - last_count_t) >= 1.5:
                robust_count += 1
                last_count_t = t
                count_times.append(t)
                seen_a = False

    print("=== Part 1: Forging billet count (Ground truth = 8 billets) ===")
    print(f"  Naive 1-px tripwire (conf >= 0.50):           {naive_count} counted (error: {naive_count - 8:+d})")
    print(f"  ByteTrack 2-stage + A->B hysteresis + 1.5 s:  {robust_count} counted (error: {robust_count - 8:+d})")


def simulate_cycle_times() -> None:
    """Inter-piece cycle times with one 42 s die-lubrication stoppage mixed in."""
    deltas = [4.2, 4.1, 4.3, 4.4, 42.0, 4.5, 4.6, 4.8, 4.9, 5.1]
    med = statistics.median(deltas)
    stop_thresh = 3.0 * med
    normal = [d for d in deltas if d <= stop_thresh]
    stops = [d for d in deltas if d > stop_thresh]

    # Rolling EWMA (alpha = 0.3) on normal cycles only
    alpha = 0.30
    ewma = normal[0]
    for d in normal[1:]:
        ewma = alpha * d + (1.0 - alpha) * ewma

    print("\n=== Part 2: Cycle-time & stoppage filtering ===")
    print(f"  Raw mean (polluted by stoppage): {statistics.mean(deltas):.2f} s")
    print(f"  Median cycle: {med:.2f} s | Stoppage threshold (3x median): {stop_thresh:.2f} s")
    print(f"  Separated: {len(normal)} normal cycles (mean {statistics.mean(normal):.2f} s) + {len(stops)} stoppage ({stops[0]:.1f} s)")
    print(f"  Final EWMA (alpha=0.30): {ewma:.2f} s (rising trend vs initial {normal[0]:.2f} s)")


def rgb_to_lab(r: float, g: float, b: float) -> tuple[float, float, float]:
    """Standard sRGB (0-255) to CIE L*a*b* (D65) using stdlib math."""
    def lin(c: float) -> float:
        c = max(0.0, min(1.0, c / 255.0))
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    rl, gl, bl = lin(r), lin(g), lin(b)
    x = (rl * 0.4124 + gl * 0.3576 + bl * 0.1805) / 0.95047
    y = (rl * 0.2126 + gl * 0.7152 + bl * 0.0722) / 1.00000
    z = (rl * 0.0193 + gl * 0.1192 + bl * 0.9505) / 1.08883

    def f(t: float) -> float:
        return t ** (1 / 3) if t > 0.008856 else (7.787 * t) + (16.0 / 116.0)

    fx, fy, fz = f(x), f(y), f(z)
    return (116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz))


def delta_e(lab1: tuple[float, float, float], lab2: tuple[float, float, float]) -> float:
    return math.sqrt(sum((a - b) ** 2 for a, b in zip(lab1, lab2)))


def simulate_colour_batch() -> None:
    """
    Registered paint palette under neutral white (grey card reads 200, 200, 200):
      - Crimson Red: (185, 38, 42)
      - Flame Orange: (215, 95, 30)
      - Cobalt Blue: (36, 78, 175)
    Under evening warm sodium lamp, grey card shifts to (230, 195, 130).
    A Crimson Red frame looks yellowish-orange before white balance: (212, 75, 28)
    plus 15% specular glare pixels at (252, 248, 240).
    """
    palette = {
        "Crimson Red": rgb_to_lab(185, 38, 42),
        "Flame Orange": rgb_to_lab(215, 95, 30),
        "Cobalt Blue": rgb_to_lab(36, 78, 175),
    }
    # Simulated crop pixels: Crimson Red (185, 38, 42) under warm yellow sodium lamp
    # (grey card reads 236, 240, 124 vs neutral 200, 200, 200) + 15% specular glare
    raw_pixels = [(218, 46, 26)] * 17 + [(252, 248, 230)] * 3
    ref_card_warm = (236.0, 240.0, 124.0)
    ref_target = 200.0

    # Naive: mean RGB of all pixels, no white balance, no glare clipping
    mean_raw = tuple(sum(p[i] for p in raw_pixels) / len(raw_pixels) for i in range(3))
    lab_raw = rgb_to_lab(*mean_raw)
    naive_best = min(palette, key=lambda k: delta_e(lab_raw, palette[k]))

    # Optimised: clip top 15% brightest glare pixels + reference-card white balance
    by_lum = sorted(raw_pixels, key=lambda p: 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2])
    clipped = by_lum[:17]  # drop top 15% specular glare
    wb_pixels = [
        (
            min(255.0, p[0] * (ref_target / ref_card_warm[0])),
            min(255.0, p[1] * (ref_target / ref_card_warm[1])),
            min(255.0, p[2] * (ref_target / ref_card_warm[2])),
        )
        for p in clipped
    ]
    med_wb = tuple(statistics.median(p[i] for p in wb_pixels) for i in range(3))
    lab_wb = rgb_to_lab(*med_wb)
    opt_best = min(palette, key=lambda k: delta_e(lab_wb, palette[k]))

    print("\n=== Part 3: CIELAB colour-batch classification (True colour = Crimson Red) ===")
    print(f"  Naive mean RGB (glare + warm lamp):  classified as {naive_best} (Delta-E to Red={delta_e(lab_raw, palette['Crimson Red']):.1f}, Orange={delta_e(lab_raw, palette['Flame Orange']):.1f})")
    print(f"  Glare-clipped + grey-card WB + LAB:  classified as {opt_best} (Delta-E to Red={delta_e(lab_wb, palette['Crimson Red']):.1f}, Orange={delta_e(lab_wb, palette['Flame Orange']):.1f})")


if __name__ == "__main__":
    simulate_forging_counter()
    simulate_cycle_times()
    simulate_colour_batch()
