"""Chatter stability lobe diagram practice set.

Pedagogical SDOF regenerative-chatter lobes (Yue / Tlusty form).
b_lim = -1 / (2 ks Re{G}); spindle from tooth-passing phase.
Numbers are from this simulation only.
Run: python3 chatter-exercise.py
"""
from __future__ import annotations

import math

# Illustrative modal + cutting parameters (not a real machine)
FN0 = 800.0      # Hz
ZETA0 = 0.02
K0 = 2.0e7       # N/m
KS0 = 700e6      # N/m²
NT0 = 4


def frf(r, K=K0, zeta=ZETA0):
    denom = (1 - r * r) ** 2 + (2 * zeta * r) ** 2
    GR = (1 - r * r) / (K * denom)
    GI = (-2 * zeta * r) / (K * denom)
    return GR, GI


def b_lim(r, K=K0, zeta=ZETA0, ks=KS0):
    GR, _ = frf(r, K=K, zeta=zeta)
    if GR >= 0:
        return float("inf")
    return -1.0 / (2.0 * ks * GR)


def b_min(K=K0, zeta=ZETA0, ks=KS0):
    return 2 * K * zeta * (1 + zeta) / ks


def lobe_points(n_lobe, fn=FN0, K=K0, zeta=ZETA0, ks=KS0, nt=NT0,
                r_min=1.01, r_max=1.4, n=120):
    pts = []
    for i in range(n):
        r = r_min + (r_max - r_min) * i / (n - 1)
        GR, GI = frf(r, K=K, zeta=zeta)
        if GR >= -1e-18:
            continue
        eps = math.pi + 2.0 * math.atan(GI / GR)
        f = r * fn
        denom = n_lobe + eps / (2 * math.pi)
        if denom <= 0:
            continue
        ft = f / denom
        rpm = 60.0 * ft / nt
        b = b_lim(r, K=K, zeta=zeta, ks=ks)
        if 500 <= rpm <= 18000 and math.isfinite(b) and b > 0:
            pts.append((rpm, b * 1000.0))
    pts.sort(key=lambda x: x[0])
    return pts


def best_pocket(lobes, rpm_lo=2000, rpm_hi=16000):
    best_rpm, best_b = None, -1.0
    for rpm in range(rpm_lo, rpm_hi + 1, 25):
        heights = []
        for pts in lobes:
            if not pts:
                continue
            nearest = min(pts, key=lambda p: abs(p[0] - rpm))
            if abs(nearest[0] - rpm) < 80:
                heights.append(nearest[1])
        if not heights:
            continue
        b = min(heights)
        if b > best_b:
            best_b, best_rpm = b, rpm
    return best_rpm, best_b


if __name__ == "__main__":
    print("Chatter stability lobes — practice set (simulation only)\n")
    bm = b_min() * 1000
    print(f"Part 0 · Unconditional stability depth b_min = {bm:.3f} mm")
    print("  (any depth below this is stable at every speed for this SDOF toy)")

    lobes = [lobe_points(n) for n in range(0, 5)]
    for n, pts in enumerate(lobes):
        if not pts:
            print(f"Part 1 · Lobe {n}: no samples in band")
            continue
        bmax = max(p[1] for p in pts)
        rpm_at = max(pts, key=lambda p: p[1])[0]
        print(f"Part 1 · Lobe {n}: {len(pts)} pts · peak ≈ {bmax:.2f} mm near {rpm_at:.0f} rpm")

    rpm, b = best_pocket(lobes)
    print(f"\nPart 2 · Deepest sampled pocket in 2–16k rpm: ≈ {b:.2f} mm at ≈ {rpm} rpm")
    print("  (near lobe intersections — the classic sweet-spot story)")

    lobes2 = [lobe_points(n, zeta=0.04) for n in range(0, 5)]
    bm2 = b_min(zeta=0.04) * 1000
    rpm2, b2 = best_pocket(lobes2)
    print(f"\nPart 3 · Double ζ to 0.04: b_min {bm2:.3f} mm (was {bm:.3f}); pocket ≈ {b2:.2f} mm @ {rpm2} rpm")

    lobes6 = [lobe_points(n, nt=6) for n in range(0, 5)]
    rpm6, b6 = best_pocket(lobes6)
    print(f"Part 4 · 6 teeth instead of 4: pocket ≈ {b6:.2f} mm @ {rpm6} rpm (lobes shift in rpm)")

    r = 1.05
    GR, GI = frf(r)
    print(f"\nHand check · r=1.05: GR={GR:.3e}, GI={GI:.3e}, b_lim={b_lim(r)*1000:.3f} mm")
