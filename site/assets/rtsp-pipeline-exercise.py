#!/usr/bin/env python3
"""
Lesson 1 practice script: Multi-stream RTSP video pipelines on a single plant PC.
Standard library only. Illustrative engineering model for decode budgets,
GOP ring-buffer RAM, IDR-aligned clip flushes, and RTSP TCP reconnect backoff.
"""

from dataclasses import dataclass
import math


@dataclass
class StreamProfile:
    name: str
    width: int
    height: int
    fps: float
    bitrate_kbps: float
    gop_seconds: float


SUB_STREAM = StreamProfile("Sub-stream (640x360)", 640, 360, 10.0, 512.0, 2.0)
MAIN_STREAM = StreamProfile("Main-stream (1920x1080)", 1920, 1080, 15.0, 3000.0, 2.0)


def megapixels_per_sec(profile: StreamProfile, cameras: int) -> float:
    return (profile.width * profile.height * profile.fps * cameras) / 1_000_000.0


def ring_buffer_mb(bitrate_kbps: float, seconds: float, cameras: int) -> tuple[float, float]:
    # 1 byte = 8 bits; 1 MB = 1,000,000 bytes (decimal MB for network bitrates)
    per_cam = (bitrate_kbps * 1000.0 / 8.0) * seconds / 1_000_000.0
    return per_cam, per_cam * cameras


def aligned_clip_window(
    event_time_s: float, pre_s: float, post_s: float, gop_s: float
) -> tuple[float, float, int]:
    """Snap clip start down to the preceding IDR keyframe so zero transcoding is needed."""
    raw_start = max(0.0, event_time_s - pre_s)
    idr_start = math.floor(raw_start / gop_s) * gop_s
    clip_end = event_time_s + post_s
    num_gops = math.ceil((clip_end - idr_start) / gop_s)
    return idr_start, clip_end, num_gops


def watchdog_reconnect_schedule(
    stale_threshold_s: float,
    base_backoff_s: float,
    max_backoff_s: float,
    attempts: int,
) -> list[tuple[int, float, float]]:
    """Simulate exponential backoff with cap after a silent RTSP stall."""
    schedule = []
    elapsed = stale_threshold_s
    delay = base_backoff_s
    for attempt in range(1, attempts + 1):
        schedule.append((attempt, elapsed, delay))
        elapsed += delay
        delay = min(max_backoff_s, delay * 2.0)
    return schedule


def main() -> None:
    print("=== Part 1: Pixel-rate budget (12 plant cameras) ===")
    cameras = 12
    sub_mp = megapixels_per_sec(SUB_STREAM, cameras)
    main_mp = megapixels_per_sec(MAIN_STREAM, cameras)
    ratio = main_mp / sub_mp
    # Illustrative single-core software H.264 decode capacity ~18 MP/s per core
    sw_cores_sub = sub_mp / 18.0
    sw_cores_main = main_mp / 18.0
    print(f"12x {SUB_STREAM.name} @ {SUB_STREAM.fps:.0f} FPS:  {sub_mp:6.2f} MP/s  (~{sw_cores_sub:.1f} CPU cores in software)")
    print(f"12x {MAIN_STREAM.name} @ {MAIN_STREAM.fps:.0f} FPS: {main_mp:6.2f} MP/s  (~{sw_cores_main:.1f} CPU cores in software)")
    print(f"Main-to-sub pixel ratio: {ratio:.2f}x decode work")

    print("\n=== Part 2: Dual-stream hybrid (10 sub-streams + 2 main-streams) ===")
    hybrid_mp = megapixels_per_sec(SUB_STREAM, 10) + megapixels_per_sec(MAIN_STREAM, 2)
    print(f"Hybrid pixel rate: {hybrid_mp:.2f} MP/s ({(1.0 - hybrid_mp / main_mp) * 100:.1f}% less decode work than 12 main-streams)")

    print("\n=== Part 3: Zero-transcode 60 s H.264 GOP ring buffer RAM ===")
    sub_per, sub_tot = ring_buffer_mb(512.0, 60.0, 12)
    main_per, main_tot = ring_buffer_mb(2000.0, 60.0, 12)
    raw_rgb_per = (1920 * 1080 * 3 * 15 * 60) / 1_000_000.0
    print(f"Encoded sub-stream (512 kbps, 60 s):   {sub_per:6.2f} MB/cam | 12 cams = {sub_tot:6.2f} MB")
    print(f"Encoded main-stream (2000 kbps, 60 s): {main_per:6.2f} MB/cam | 12 cams = {main_tot:6.2f} MB")
    print(f"Decoded 1080p RGB frames (15 FPS, 60 s): {raw_rgb_per:8.1f} MB/cam ({raw_rgb_per / main_per:.0f}x larger than encoded)")

    print("\n=== Part 4: IDR-aligned clip flush (event at t = 143.4 s) ===")
    idr_start, clip_end, gops = aligned_clip_window(143.4, pre_s=20.0, post_s=10.0, gop_s=2.0)
    print(f"Requested window [123.4 s, 153.4 s] -> IDR-aligned [{idr_start:.1f} s, {clip_end:.1f} s] ({clip_end - idr_start:.1f} s, {gops} GOPs, 0 frames re-encoded)")

    print("\n=== Part 5: RTSP TCP watchdog reconnect schedule (stale > 5 s) ===")
    sched = watchdog_reconnect_schedule(stale_threshold_s=5.0, base_backoff_s=2.0, max_backoff_s=30.0, attempts=6)
    for attempt, t_s, wait_s in sched:
        print(f"Attempt {attempt}: fires at t = {t_s:5.1f} s, next backoff = {wait_s:4.1f} s")


if __name__ == "__main__":
    main()
