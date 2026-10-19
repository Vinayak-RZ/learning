"""Edge runtimes for plants: practice set.

Companion to the "Edge runtimes for plants" lesson (topics/software/edge-runtimes-for-plants).
Needs only numpy. Every number is made up but sized like a real line.
Run:  python3 edge-exercise.py
"""
import numpy as np

rng = np.random.default_rng(11)


def mb(b):
    return f"{b / 1e6:,.1f} MB"


# ---------------------------------------------------------------------------
# Part 1. How much data does the line make?
# ---------------------------------------------------------------------------
tags, hz, bytes_per_value = 1000, 1.0, 16      # 16 B: id, value, timestamp, quality
R = tags * hz * bytes_per_value                 # bytes per second
print("Part 1. Data rate")
print(f"  {tags} tags x {hz:g} Hz x {bytes_per_value} B = {R / 1000:.1f} kB/s = {R * 8 / 1000:.0f} kbit/s")
print(f"  per day: {R * 86400 / 1e9:.2f} GB")

# ---------------------------------------------------------------------------
# Part 2. How long an outage can the disk ride out?
# ---------------------------------------------------------------------------
print("\nPart 2. Buffer sizing")
for buf in (256e6, 1e9, 32e9):
    print(f"  {buf / 1e9:6.3f} GB buffer lasts {buf / R / 3600:7.1f} h")
weekend = 72 * 3600 * R
print(f"  a 72 h weekend outage needs {weekend / 1e9:.2f} GB; with 50% headroom {1.5 * weekend / 1e9:.2f} GB")

# ---------------------------------------------------------------------------
# Part 3. Catch-up after a 2 h outage, and what FIFO does to an alarm
# ---------------------------------------------------------------------------
print("\nPart 3. Catch-up time = backlog / (uplink - live rate)")
backlog = R * 2 * 3600
for kbit in (160, 1000, 10000):
    U = kbit * 1000 / 8
    t = backlog / (U - R)
    # FIFO: an alarm raised 5 min after reconnect joins the back of the queue
    q_at_alarm = max(0.0, backlog - 300 * (U - R))
    fifo_delay = q_at_alarm / U
    print(f"  {kbit:>6} kbit/s: backlog {mb(backlog)}, catch-up {t / 60:6.1f} min, "
          f"FIFO alarm waits {fifo_delay / 60:5.1f} min, live-first ~0")

# ---------------------------------------------------------------------------
# Part 4. Minute-by-minute store and forward, 12 h outage, 256 MB disk
# ---------------------------------------------------------------------------
def store_and_forward(R, U, cap, out0, out1, policy):
    """Return lost bytes per minute of measurement, peak backlog and catch-up minutes."""
    queue = []                    # [minute, bytes] oldest first
    lost = np.zeros(1440)
    peak, caught = 0.0, None
    for m in range(1440):
        online = not (out0 <= m < out1)
        budget = U * 60 if online else 0.0
        live = R * 60
        s = min(budget, live)     # live-first
        budget -= s
        if live - s > 0:
            queue.append([m, live - s])
        while budget > 0 and queue:
            take = min(budget, queue[0][1])
            queue[0][1] -= take
            budget -= take
            if queue[0][1] <= 1e-6:
                queue.pop(0)
        total = sum(b for _, b in queue)
        while total > cap:
            i = 0 if policy == "oldest" else -1
            d = min(total - cap, queue[i][1])
            queue[i][1] -= d
            lost[queue[i][0]] += d
            total -= d
            if queue[i][1] <= 1e-6:
                queue.pop(i)
        peak = max(peak, total)
        if m >= out1 and caught is None and total < 1:
            caught = m - out1
    return lost, peak, caught


print("\nPart 4. 12 h outage from 08:00, 256 MB disk, 1 Mbit/s uplink")
for policy in ("oldest", "newest"):
    lost, peak, caught = store_and_forward(R, 125_000, 256e6, 480, 1200, policy)
    idx = np.nonzero(lost)[0]
    a, b = idx[0], idx[-1] + 1
    print(f"  drop {policy}: lost {mb(lost.sum())} = {lost.sum() / R / 3600:.2f} h, "
          f"measurements from {a // 60:02d}:{a % 60:02d} to {b // 60:02d}:{b % 60:02d}; catch-up {caught} min")

# ---------------------------------------------------------------------------
# Part 5. Latency budget: decide at the edge or in the cloud?
# ---------------------------------------------------------------------------
print("\nPart 5. Latency: a reject gate must fire within 100 ms of the camera frame")
n = 200_000
cloud = rng.lognormal(np.log(45), 0.45, n) + 25        # WAN round trip + cloud inference, ms
cloud[rng.random(n) < 0.002] += 1000                  # rare retransmits / reconnects
edge = 12 + rng.gamma(4, 1.0, n)                      # local inference on the box, ms
for name, x in (("cloud", cloud), ("edge", edge)):
    p50, p99, p999 = np.percentile(x, [50, 99, 99.9])
    print(f"  {name:5}: median {p50:6.1f} ms, p99 {p99:7.1f} ms, p99.9 {p999:7.1f} ms, "
          f"late (>100 ms) {np.mean(x > 100) * 100:5.2f}%")
print(f"  at 10 parts/s for a day, cloud misses about {np.mean(cloud > 100) * 10 * 86400:,.0f} gates")

# ---------------------------------------------------------------------------
# Part 6. Reconnect storm after a site-wide outage
# ---------------------------------------------------------------------------
print("\nPart 6. 500 boxes reconnect at once; broker admits 40 connections per second")
def storm(jitter, boxes=500, rate=40, base=1.0, cap=64.0, horizon=600):
    next_try = np.zeros(boxes)
    attempt = np.zeros(boxes, dtype=int)
    done = np.zeros(boxes, dtype=bool)
    peak, t_all = 0, None
    for sec in range(horizon):
        trying = np.nonzero((~done) & (next_try < sec + 1) & (next_try >= sec))[0]
        if sec > 0:
            peak = max(peak, len(trying))   # retry bursts, after the first rush
        ok = rng.permutation(trying)[:rate]
        done[ok] = True
        fail = np.setdiff1d(trying, ok)
        attempt[fail] += 1
        delay = np.minimum(cap, base * 2.0 ** attempt[fail])
        if jitter:
            delay = rng.uniform(0, delay)     # "full jitter"
        next_try[fail] = sec + 1 + delay
        if done.all():
            t_all = sec + 1
            break
    return peak, t_all
for jitter in (False, True):
    peak, t_all = storm(jitter)
    print(f"  backoff {'with full jitter' if jitter else 'without jitter  '}: worst retry burst {peak:3d} in one second, "
          f"all connected after {t_all} s")

# ---------------------------------------------------------------------------
# Part 7. How big must a canary be?
# ---------------------------------------------------------------------------
print("\nPart 7. P(canary of n boxes contains at least one affected box) = 1 - (1 - p)^n")
for p in (0.10, 0.05, 0.01):
    row = ", ".join(f"n={n}: {1 - (1 - p) ** n:.2f}" for n in (10, 20, 50))
    need = int(np.ceil(np.log(0.05) / np.log(1 - p)))
    print(f"  p={p:.2f}: {row}; n for 95% = {need}")

# ---------------------------------------------------------------------------
# Part 8. Watchdog timing
# ---------------------------------------------------------------------------
print("\nPart 8. Service pings the watchdog every 10 s; WatchdogSec = 30 s; restart takes 8 s")
hang = rng.uniform(0, 1000, 100_000)                  # when the service hangs, s
last_ping = np.floor(hang / 10) * 10
detect = last_ping + 30 - hang
down = detect + 8
print(f"  detection {detect.min():.1f} to {detect.max():.1f} s after the hang; "
      f"downtime median {np.median(down):.1f} s, worst {down.max():.1f} s")

# ---------------------------------------------------------------------------
# Part 9. Send features, not samples
# ---------------------------------------------------------------------------
print("\nPart 9. Edge inference: one 1 kHz vibration channel")
raw = 1000 * 2                                        # 1 kHz x 16-bit
features = 24 * 4 / 10                                # 24 float32 features every 10 s
print(f"  raw {raw / 1000:.1f} kB/s = {raw * 86400 / 1e9:.2f} GB/day; features {features:.1f} B/s = "
      f"{features * 86400 / 1e6:.2f} MB/day; ratio {raw / features:,.0f}x")
