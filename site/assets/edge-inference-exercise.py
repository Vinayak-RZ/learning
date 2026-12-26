#!/usr/bin/env python3
"""
Lesson 2 practice script: Edge inference optimisation, quantisation & licensing traps.
Standard library only. Illustrative engineering model for:
  1. Un-gated vs task-adaptive + motion-gated inference budgets across 12 plant cameras.
  2. Symmetric INT8 post-training quantisation error on synthetic layer activations.
  3. Hardware throughput headroom: Intel CPU/iGPU (OpenVINO INT8) vs entry GPU (TensorRT FP16).
"""

from dataclasses import dataclass
import math


@dataclass
class CameraGroup:
    name: str
    count: int
    naive_fps: float
    adaptive_fps: float
    active_duty: float  # fraction of frames that pass motion gating


PLANT_CAMERAS = [
    CameraGroup("Drop hammers (fast throw)", 7, 15.0, 12.0, 0.50),
    CameraGroup("Trim / exit conveyors", 2, 15.0, 8.0, 0.75),
    CameraGroup("Warehouse utilisation & staging", 3, 15.0, 2.0, 0.80),
]


def inference_budget(groups: list[CameraGroup]) -> tuple[float, float, float]:
    naive = sum(g.count * g.naive_fps for g in groups)
    adaptive_only = sum(g.count * g.adaptive_fps for g in groups)
    gated = sum(g.count * g.adaptive_fps * g.active_duty for g in groups)
    return naive, adaptive_only, gated


def symmetric_int8_quant_demo() -> tuple[float, float, float]:
    """Compare FP32 vs symmetric INT8 quantisation on a synthetic activation vector."""
    # Smooth activations plus one moderate outlier, typical of post-ReLU/SiLU feature maps
    vals = [round(math.sin(i * 0.37) * 2.4 + math.cos(i * 0.13) * 1.1, 6) for i in range(64)]
    max_abs = max(abs(v) for v in vals)
    scale = max_abs / 127.0
    reconstructed = [max(-127, min(127, round(v / scale))) * scale for v in vals]
    errors = [abs(a - b) for a, b in zip(vals, reconstructed)]
    mae = sum(errors) / len(errors)
    max_err = max(errors)
    return scale, mae, max_err


def main() -> None:
    naive, adaptive_only, gated = inference_budget(PLANT_CAMERAS)
    print("=== Part 1: 12-camera inference budget (inferences / second) ===")
    for g in PLANT_CAMERAS:
        g_naive = g.count * g.naive_fps
        g_gated = g.count * g.adaptive_fps * g.active_duty
        print(f"  {g.name:32s}: naive {g_naive:5.1f} -> gated {g_gated:5.1f} inf/s")
    print(f"Total naive (15 FPS everywhere):        {naive:6.1f} inf/s")
    print(f"Total task-adaptive FPS only:           {adaptive_only:6.1f} inf/s ({(1 - adaptive_only/naive)*100:.1f}% drop)")
    print(f"Total adaptive + motion gating:         {gated:6.1f} inf/s ({(1 - gated/naive)*100:.1f}% drop)")

    print("\n=== Part 2: Hardware headroom against gated 58.8 inf/s load (illustrative) ===")
    # Illustrative single-box capacities for a small Apache-2.0 detector (RT-DETR-R18 / RF-DETR-Nano class)
    backends = [
        ("Intel Core i7 CPU (ONNX FP32)", 35.0),
        ("Intel Core i7 + iGPU (OpenVINO INT8)", 100.0),
        ("Entry NVIDIA GPU (TensorRT FP16 batched)", 420.0),
    ]
    for label, cap in backends:
        util = (gated / cap) * 100.0
        status = "OVERLOAD" if util > 100 else ("TIGHT" if util > 70 else "HEADROOM")
        print(f"  {label:42s}: {util:5.1f}% load ({status})")

    print("\n=== Part 3: Symmetric INT8 quantisation error (64 synthetic activations) ===")
    scale, mae, max_err = symmetric_int8_quant_demo()
    print(f"  Quantisation scale = {scale:.5f} | MAE = {mae:.5f} | Max error = {max_err:.5f} (<= scale/2 = {scale/2:.5f})")

    print("\n=== Part 4: Two-stage cascade savings (OCR on 2 packing benches) ===")
    # Running PP-OCRv4 (67 ms CPU via OpenVINO) continuously at 5 FPS vs triggered once every 12 s
    cont_ms_per_s = 2 * 5 * 67.0
    trig_ms_per_s = 2 * (1.0 / 12.0) * 67.0
    print(f"  Continuous 5 FPS on 2 benches: {cont_ms_per_s:6.1f} ms of CPU per second ({cont_ms_per_s/10:.1f}% of one core)")
    print(f"  Event-triggered (1 burst/12s): {trig_ms_per_s:6.1f} ms of CPU per second ({trig_ms_per_s/10:.2f}% of one core, {cont_ms_per_s/trig_ms_per_s:.0f}x less work)")


if __name__ == "__main__":
    main()
