#!/usr/bin/env python3
"""
Lesson 5 practice script: Automated visual quality inspection & anomaly detection.
Standard library only. Illustrative engineering model for:
  1. Dual-branch anomaly scoring (local structural vs global logical anomalies).
  2. Multi-frame agreement false-alarm suppression on a paint/assembly inspection line.
  3. Camera-tamper and optical-drift health monitor (brightness, dust/oil blur, bump shift).
"""


def dual_branch_demo() -> None:
    """
    EfficientAD combines two normalised anomaly maps:
      - Local student-teacher map (catches local structural flaws: paint runs, scratches, pinholes).
      - Global autoencoder map (catches logical flaws: missing bracket, wrong fork geometry).
    Combined score = 0.5 * local + 0.5 * global (illustrative normalised scale).
    Threshold = 0.50.
    """
    cases = [
        ("Good painted frame",                 0.18, 0.20),
        ("Paint pinhole (structural flaw)",    0.92, 0.22),
        ("Missing brake bracket (logical)",    0.24, 0.88),
        ("Glossy glare without diffuser",      0.78, 0.19),
    ]
    thresh = 0.50
    print("=== Part 1: Dual-branch anomaly scoring (threshold = 0.50) ===")
    for name, loc, glob in cases:
        local_only = "FLAG" if loc >= thresh else "PASS"
        combined = 0.5 * loc + 0.5 * glob
        both = "FLAG" if combined >= thresh else "PASS"
        print(f"  {name:34s} | local={loc:.2f} ({local_only:4s}) | global={glob:.2f} | combined={combined:.2f} ({both})")


def multiframe_suppression_demo() -> None:
    """
    Suppose a single-frame anomaly model has a 4.0% false-positive rate (FPR) on good parts
    and 96.0% true-positive rate (TPR) on real defects across independent viewing angles.
    Compare 1-frame trigger vs 2-of-2 consecutive frames vs 2-of-3 frames on 1,000 good + 20 bad parts.
    """
    p_fp = 0.04
    p_tp = 0.96
    good_n = 1000
    bad_n = 20

    # 1-frame
    fp_1 = good_n * p_fp
    tp_1 = bad_n * p_tp
    prec_1 = tp_1 / (tp_1 + fp_1)

    # 2-of-2 consecutive frames
    fp_22 = good_n * (p_fp ** 2)
    tp_22 = bad_n * (p_tp ** 2)
    prec_22 = tp_22 / (tp_22 + fp_22)

    # 2-of-3 frames: P(>=2) = 3*p^2*(1-p) + p^3
    p_fp_23 = 3 * (p_fp ** 2) * (1 - p_fp) + (p_fp ** 3)
    p_tp_23 = 3 * (p_tp ** 2) * (1 - p_tp) + (p_tp ** 3)
    fp_23 = good_n * p_fp_23
    tp_23 = bad_n * p_tp_23
    prec_23 = tp_23 / (tp_23 + fp_23)

    print("\n=== Part 2: Multi-frame agreement on 1,000 good + 20 defective parts ===")
    print(f"  1-frame rule:   false alarms = {fp_1:5.1f} | caught = {tp_1:4.1f}/20 | QA precision = {prec_1*100:5.1f}%")
    print(f"  2-of-3 rule:    false alarms = {fp_23:5.1f} | caught = {tp_23:4.1f}/20 | QA precision = {prec_23*100:5.1f}%")
    print(f"  2-of-2 rule:    false alarms = {fp_22:5.1f} | caught = {tp_22:4.1f}/20 | QA precision = {prec_22*100:5.1f}%")


def camera_health_monitor() -> None:
    """1-minute cron health check against Day-1 reference metrics."""
    ref = {"brightness": 128.0, "laplacian_var": 850.0, "homography_px": 0.0}
    snapshots = [
        ("Normal shift",                124.0, 810.0, 0.8),
        ("LED arch dimmer failing",      62.0, 790.0, 0.9),
        ("Oil mist coating lens",       118.0, 210.0, 1.1),
        ("Forklift bumped camera mount",126.0, 830.0, 14.5),
    ]
    print("\n=== Part 3: Camera-tamper & optical-drift health monitor ===")
    for label, br, lap, shift in snapshots:
        alerts = []
        if abs(br - ref["brightness"]) / ref["brightness"] > 0.30:
            alerts.append("BRIGHTNESS_DRIFT")
        if lap < 0.45 * ref["laplacian_var"]:
            alerts.append("LENS_BLUR/DUST")
        if shift > 5.0:
            alerts.append("MOUNT_SHIFT")
        status = ", ".join(alerts) if alerts else "OK"
        print(f"  {label:30s}: brightness={br:5.1f} | lap_var={lap:5.1f} | shift={shift:4.1f} px -> {status}")


if __name__ == "__main__":
    dual_branch_demo()
    multiframe_suppression_demo()
    camera_health_monitor()
