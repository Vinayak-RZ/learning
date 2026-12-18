#!/usr/bin/env python3
"""
Lesson 4 practice script: Two-stage industrial OCR, manifest verification & privacy-safe utilisation.
Standard library only. Illustrative engineering calculations for:
  1. Camera physics: pixels-per-character height (overhead warehouse CCTV vs bench camera).
  2. Laplacian sharpness selection on a 5-frame synthetic edge-profile burst.
  3. OCR confusion normalisation + Levenshtein fuzzy manifest matching.
  4. Shift-aware zone-occupancy idle alert debouncing (with tea/lunch break masking).
"""


def pixels_per_char(sensor_px: int, fov_mm: float, char_height_mm: float) -> float:
    return (char_height_mm / fov_mm) * sensor_px


def laplacian_variance_1d(profile: list[float]) -> float:
    """Discrete 1D second-derivative variance (sharpness proxy; higher = crisper text edges)."""
    lap = [profile[i - 1] - 2.0 * profile[i] + profile[i + 1] for i in range(1, len(profile) - 1)]
    mean = sum(lap) / len(lap)
    return sum((x - mean) ** 2 for x in lap) / len(lap)


def levenshtein(a: str, b: str) -> int:
    m, n = len(a), len(b)
    dp = list(range(n + 1))
    for i in range(1, m + 1):
        prev = dp[0]
        dp[0] = i
        for j in range(1, n + 1):
            cur = dp[j]
            cost = 0 if a[i - 1] == b[j - 1] else 1
            dp[j] = min(dp[j] + 1, dp[j - 1] + 1, prev + cost)
            prev = cur
    return dp[n]


def normalise_part_code(raw: str) -> str:
    """Apply domain regex knowledge: format AAA-9999 -> letters before '-', digits after '-'."""
    clean = raw.strip().upper().replace(" ", "")
    if "-" not in clean:
        return clean
    prefix, suffix = clean.split("-", 1)
    # In numeric suffix, fix classic stencil OCR confusions O->0, I/L->1, S->5
    suffix_fixed = suffix.replace("O", "0").replace("I", "1").replace("L", "1").replace("S", "5")
    return f"{prefix}-{suffix_fixed}"


def main() -> None:
    print("=== Part 1: Camera physics — pixels per character height (10 mm stencil) ===")
    # 1080p camera vertical resolution = 1080 px
    # Ceiling CCTV at 7 m height covers ~4,800 mm vertical FOV; bench camera at 1.2 m covers ~350 mm FOV
    ceiling_ppc = pixels_per_char(1080, 4800.0, 10.0)
    bench_ppc = pixels_per_char(1080, 350.0, 10.0)
    print(f"  Overhead 1080p CCTV (4.8 m vertical FOV): {ceiling_ppc:5.1f} px/char  (FAILS: need >= 25 px/char)")
    print(f"  Dedicated 1080p bench cam (0.35 m FOV):   {bench_ppc:5.1f} px/char  (PASSES: crisp for PP-OCRv4)")

    print("\n=== Part 2: Laplacian sharpness selection across a 5-frame main-stream burst ===")
    # Synthetic intensity step across a black-on-white character stroke (0 -> 255)
    burst = {
        "Frame 1 (heavy motion blur)":  [20, 40, 80, 125, 170, 210, 235, 240],
        "Frame 2 (moderate blur)":      [20, 25, 65, 140, 215, 238, 240, 240],
        "Frame 3 (settled, sharpest)":  [20, 20, 22, 235, 240, 240, 240, 240],
        "Frame 4 (slight hand bump)":   [20, 22, 55, 195, 235, 240, 240, 240],
        "Frame 5 (carton sliding out)": [20, 50, 105, 155, 195, 225, 238, 240],
    }
    scores = {name: laplacian_variance_1d(prof) for name, prof in burst.items()}
    best = max(scores, key=scores.get)
    for name, sc in scores.items():
        mark = "  <-- SELECTED for PP-OCRv4" if name == best else ""
        print(f"  {name:30s}: var = {sc:8.1f}{mark}")

    print("\n=== Part 3: Manifest matching with OCR confusion normalisation ===")
    manifest = ["FRG-1058", "FRG-1059", "FRG-2040", "WSH-3102"]
    ocr_reads = ["FRG-1O58", "FRG-204O", "FRG-9999"]
    for raw in ocr_reads:
        norm = normalise_part_code(raw)
        closest = min(manifest, key=lambda code: levenshtein(norm, code))
        dist = levenshtein(norm, closest)
        verdict = "VERIFIED" if dist <= 1 else "MISMATCH ALERT"
        print(f"  Raw '{raw}' -> Norm '{norm}' -> Closest '{closest}' (edit dist={dist}) -> {verdict}")

    print("\n=== Part 4: Shift-aware idle-alert debouncing (480 min shift, 1-min ticks) ===")
    # 1 = occupied/active, 0 = empty station.
    # Gaps: 6 short 2-min supply walks, 1 scheduled 30-min lunch (min 240..269), 1 real 18-min idle (min 330..347).
    occ = [1] * 480
    for start in [40, 95, 150, 200, 300, 410]:
        for t in range(start, start + 2):
            occ[t] = 0
    for t in range(240, 270):  # scheduled lunch break
        occ[t] = 0
    for t in range(330, 348):  # true unscheduled 18-min idle
        occ[t] = 0

    # Naive: alert on every empty minute
    naive_alerts = sum(1 for x in occ if x == 0)

    # Shift-aware: exclude scheduled lunch [240..269], require >= 12 continuous empty minutes, 30-min cooldown
    smart_alerts = []
    streak = 0
    cooldown = 0
    for t, active in enumerate(occ):
        if cooldown > 0:
            cooldown -= 1
        in_break = 240 <= t < 270
        if in_break or active == 1:
            streak = 0
        else:
            streak += 1
            if streak >= 12 and cooldown == 0:
                smart_alerts.append(t)
                cooldown = 30
    active_shift_mins = 480 - 30
    occupied_mins = sum(occ[t] for t in range(480) if not (240 <= t < 270))
    util_pct = (occupied_mins / active_shift_mins) * 100.0
    print(f"  Naive empty-minute alerts: {naive_alerts} alerts (unusable spam)")
    print(f"  Debounced shift-aware (>=12 min idle, break-masked, 30 min cooldown): {len(smart_alerts)} alert at min {smart_alerts[0]}")
    print(f"  Active-shift zone utilisation (no worker IDs): {util_pct:.1f}% ({occupied_mins}/{active_shift_mins} min)")


if __name__ == "__main__":
    main()
