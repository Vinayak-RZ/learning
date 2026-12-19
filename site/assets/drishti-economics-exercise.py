#!/usr/bin/env python3
"""
Lesson 6 practice script: Drishti AI case study — object-free cycle detection & unit-economics model.
Standard library only.
  Part 1: Illustrative engineering unit-economics model (edge vs cloud GPU vs continuous/event VLM,
          and the 'live cameras per engineer' margin lever). Not published Drishti financials.
  Part 2: Object-free motion-energy autocorrelation cycle detector illustrating the core principle
          of US 11,321,944 (finding repeating cycle boundaries from motion without detecting every object).
"""

import math


def unit_economics_model() -> None:
    """Illustrative engineering cost model in INR/camera/month (assumptions stated explicitly)."""
    # Edge box: ₹72,000 customer/edge PC with entry GPU amortised over 36 months across 12 cameras
    # Power: 120 W average, 16 hr/day, 30 days/month @ ₹8/kWh -> 57.6 kWh * ₹8 = ₹460.8/mo total
    box_capex_inr = 72_000.0
    amort_months = 36.0
    cams_per_box = 12.0
    monthly_hw_per_cam = (box_capex_inr / amort_months) / cams_per_box
    monthly_power_per_cam = ((0.120 * 16.0 * 30.0) * 8.0) / cams_per_box
    edge_compute_per_cam = monthly_hw_per_cam + monthly_power_per_cam

    # Cloud GPU streaming (illustrative): L4 GPU @ ₹49/hr, 16 hr/day, 30 days = ₹23,520/mo for 12 cams
    # Plus uplink bandwidth: 12 cams * 2 Mbps = 24 Mbps continuous -> ~5.18 TB/mo (illustrative ₹6,000/mo leased line share)
    cloud_gpu_per_cam = (49.0 * 16.0 * 30.0) / 12.0
    cloud_net_per_cam = 6_000.0 / 12.0
    cloud_total_per_cam = cloud_gpu_per_cam + cloud_net_per_cam

    # VLM API comparison (illustrative using public token rate $0.25/M input, 70 tok/frame, ₹86/$):
    # Continuous 1 FPS, 16 hr/day, 30 days = 1,728,000 frames -> 120.96M tokens
    cont_vlm_inr = (1_728_000 * 70 / 1_000_000.0) * 0.25 * 86.0
    # Event-triggered: 100 events/day * 30 days * 8 frames = 24,000 frames -> 1.68M input tokens (+ small prompt/output)
    event_vlm_inr = (24_000 * 70 / 1_000_000.0) * 0.25 * 86.0 + (3000 * 200 / 1_000_000.0) * 1.50 * 86.0

    print("=== Part 1: Illustrative monthly compute cost per camera (16 hr/day, 12 cams) ===")
    print(f"  Edge PC + entry GPU (36-mo amort + power): ₹{edge_compute_per_cam:7.1f}/cam/mo (HW ₹{monthly_hw_per_cam:.1f} + Power ₹{monthly_power_per_cam:.1f})")
    print(f"  Cloud GPU + continuous uplink (24 Mbps):   ₹{cloud_total_per_cam:7.1f}/cam/mo ({cloud_total_per_cam/edge_compute_per_cam:.1f}x edge)")
    print(f"  Continuous 1 FPS VLM API (input only):     ₹{cont_vlm_inr:7.1f}/cam/mo ({cont_vlm_inr/edge_compute_per_cam:.1f}x edge)")
    print(f"  Event-triggered VLM (100 events/day):      ₹{event_vlm_inr:7.1f}/cam/mo ({cont_vlm_inr/event_vlm_inr:.1f}x cheaper than continuous VLM)")

    print("\n=== Part 2: The real margin lever — 'live cameras per engineer' (₹150,000/mo loaded) ===")
    eng_monthly_inr = 150_000.0
    for cams_per_eng in [10, 30, 60, 120]:
        eng_per_cam = eng_monthly_inr / cams_per_eng
        total_edge_plus_eng = edge_compute_per_cam + eng_per_cam
        eng_share = (eng_per_cam / total_edge_plus_eng) * 100.0
        print(f"  {cams_per_eng:3d} live cams/engineer -> Eng ₹{eng_per_cam:7.1f} + Edge ₹{edge_compute_per_cam:5.1f} = ₹{total_edge_plus_eng:7.1f}/cam/mo (Eng is {eng_share:4.1f}% of cost)")


def object_free_cycle_demo() -> None:
    """
    Illustrates the principle of US 11,321,944: detect repeating cycle period from
    frame-to-frame motion energy without detecting individual tools or parts.
    True manual station cycle = 12 frames (e.g., 6.0 s at 2 FPS), with noise + occlusion dips.
    """
    n_frames = 120
    true_period = 12
    # Synthetic motion-energy curve: periodic reach/tighten/place bursts + noise + one occluded cycle
    motion = []
    for t in range(n_frames):
        phase = (t % true_period) / true_period
        # Two motion peaks per cycle (reach + tighten), attenuated during frames 48..59 (partial occlusion)
        sig = 0.65 + 0.55 * math.sin(2 * math.pi * phase) + 0.25 * math.cos(4 * math.pi * phase)
        if 48 <= t < 60:
            sig *= 0.45  # operator shoulder blocks part of station
        noise = 0.08 * math.sin(t * 1.73)
        motion.append(max(0.0, sig + noise))

    mean_m = sum(motion) / len(motion)
    centered = [m - mean_m for m in motion]
    denom = sum(x * x for x in centered)

    best_lag = 0
    best_corr = -1.0
    lag_scores = {}
    for lag in range(6, 25):
        num = sum(centered[t] * centered[t + lag] for t in range(n_frames - lag))
        corr = num / denom
        lag_scores[lag] = corr
        if corr > best_corr:
            best_corr = corr
            best_lag = lag

    print("\n=== Part 3: Object-free motion autocorrelation (US 11,321,944 principle) ===")
    print(f"  True cycle period: {true_period} frames (6.0 s @ 2 FPS) with 1 occluded cycle")
    print(f"  Detected peak lag: {best_lag} frames ({best_lag / 2.0:.1f} s) with autocorrelation r = {best_corr:.3f}")
    print(f"  Neighboring lags: lag 11 -> {lag_scores[11]:.3f}, lag 12 -> {lag_scores[12]:.3f}, lag 13 -> {lag_scores[13]:.3f}")


if __name__ == "__main__":
    unit_economics_model()
    object_free_cycle_demo()
