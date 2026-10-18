"""
Practice set for the "Deep RL for zero-defect smart forging" lesson (Ma et al. 2022, arXiv 2201.10268).
Mirrors site/assets/forge-sim.js: same toy twin, same seeded random numbers, same reward.
All physical numbers are ILLUSTRATIVE (not the paper's plant). Needs only numpy.  Run:  python3 forge-exercise.py
"""
import math
import numpy as np

SIG, D, L, N, RHO, CV, TA, TC = 5.67e-8, 0.15, 0.2, 20, 7850, 600, 20, 800
M, AREA = math.pi * (D / 2) ** 2 * L * RHO, math.pi * D * L
ZLEN, EXIT, V, BAR = 4, 21, 0.04, N * L
FIXED, PMAX = [1.6e6, 1.6e6], 4e6
TARGET, FINAL = np.array([700, 800, 960, 1040, 1085.0]), 1070
REQ, DES, TMAX = (1010, 1090), (1060, 1080), 1100
TWIN = dict(kLow=0.9, kHigh=0.2, eps=0.8)
PLANT = dict(kLow=0.9, kHigh=0.16, eps=0.85)   # the "real" line: a bit less coupling above Curie, a bit more radiation
HOLD = dict(start=16, time=540, turns=[64, 60, 60, 64, 64, 60, 60, 64], speed=0.04)
MASK32 = 0xFFFFFFFF


def rng(seed):
    """mulberry32, bit-identical to the JS version."""
    a = [seed & MASK32]
    def nxt():
        a[0] = (a[0] + 0x6D2B79F5) & MASK32
        t = a[0]
        t = ((t ^ (t >> 15)) * (t | 1)) & MASK32
        t = (t ^ ((t + ((t ^ (t >> 7)) * (t | 61))) & MASK32)) & MASK32
        return ((t ^ (t >> 14)) & MASK32) / 4294967296
    return nxt


def gauss(R):
    u = R() + 1e-12
    return math.sqrt(-2 * math.log(u)) * math.cos(2 * math.pi * R())


def loss(T, eps):
    """Heat lost per segment (W): free convection 1.86*dT^1.33 plus radiation (paper eqs. 2-3, with area)."""
    return AREA * 1.86 * np.maximum(0, T - TA) ** 1.33 + AREA * SIG * eps * ((T + 273) ** 4 - (TA + 273) ** 4)


def zones_of(head):
    """Zone index (0-4) under each segment's centre, -1 outside the furnace."""
    x = head - (np.arange(N) + 0.5) * L
    z = np.floor(x / ZLEN).astype(int)
    return np.where((x >= 0) & (x < 20), z, -1)


def powers(params, Tz, hold):
    out = FIXED + [0, 0, 0]
    for j in range(3):
        z = j + 2
        b, g = params[j] * 1e6, params[3 + j] * 1e4
        tgt = (params[6 + j] if len(params) > 6 else 900) if hold else TARGET[z]
        out[z] = b if math.isnan(Tz[z]) else min(PMAX, max(0, b + g * (tgt - Tz[z])))
    if hold:
        out[0] = out[1] = 0
    return out


def episode(mode="normal", ctrl=None, hold_ctrl=None, physics=TWIN, mask=None, noise=3, seed=1, start_jitter=0):
    R = rng(seed)
    T = np.full(N, TA + (gauss(R) * 5 if noise else 0.0))
    head, t, reward, maxT = 0.0, 0, 0.0, 0.0
    hold_at = HOLD["start"] + ((R() - 0.5) * 2 * start_jitter if start_jitter else 0) if mode == "hold" else math.inf
    phase, hold_t, direction, turn, turn_t = "run", 0, -1, 0, 0
    Tout, seg_max = np.full(N, np.nan), np.full(N, -np.inf)
    while head - BAR < EXIT and t < 4000:
        if phase == "run" and head >= hold_at:
            phase = "hold"
        c = hold_ctrl if phase == "hold" else ctrl
        z = zones_of(head)
        meas = np.array([T[i] + gauss(R) * noise if z[i] >= 0 else 0.0 for i in range(N)])
        Tz = [meas[z == k].mean() if (z == k).any() else math.nan for k in range(5)]
        if "fixed" in c:
            fx = [v * 1e6 for v in c["fixed"]]
            p = [0, 0] + fx if phase == "hold" else FIXED + fx
        else:
            p = powers(c["params"], Tz, phase == "hold")
        p = np.array(p, dtype=float)
        if mask is not None:                     # hard constraint: switch off a controlled zone holding any element above `mask`
            for zz in set(z[(z >= 2) & (T > mask)]):
                p[zz] = 0
        pseg = np.where(z >= 0, p[np.clip(z, 0, 4)] / (ZLEN / L), 0.0)
        k = np.where(T < TC, physics["kLow"], physics["kHigh"])
        T = T + (k * pseg - loss(T, physics["eps"])) / (M * CV)
        maxT = max(maxT, T.max()); seg_max = np.maximum(seg_max, T)
        target = np.where(z >= 0, TARGET[np.clip(z, 0, 4)], FINAL)
        r_even = min(1, max(-2, -math.log10(np.abs(T - target).mean())))
        r_heat = -5 if (T > TMAX).any() else 0
        r_move = 3 * min(1, max(0, head / EXIT))
        reward += r_even + r_heat + r_move
        if phase == "hold":
            head += direction * HOLD["speed"]; turn_t += 1; hold_t += 1
            if turn_t >= HOLD["turns"][turn % 8]:
                turn_t, turn, direction = 0, turn + 1, -direction
            if hold_t >= HOLD["time"]:
                phase = "after"
        else:
            head += V
        out_now = np.isnan(Tout) & (head - (np.arange(N) + 0.5) * L >= EXIT)
        Tout[out_now] = T[out_now]
        t += 1
    Tout[np.isnan(Tout)] = T[np.isnan(Tout)]
    ok = seg_max <= TMAX
    return dict(T=Tout, reward=reward, maxT=maxT,
                inDes=np.mean(ok & (Tout >= DES[0]) & (Tout <= DES[1])),
                inReq=np.mean(ok & (Tout >= REQ[0]) & (Tout <= REQ[1])), hot=np.mean(~ok))


def evaluate(n=40, **kw):
    eps = [episode(noise=3, start_jitter=1, seed=100 + s, **kw) for s in range(n)]
    allT = np.array([e["T"] for e in eps])
    return dict(inDes=np.mean([e["inDes"] for e in eps]), inReq=np.mean([e["inReq"] for e in eps]),
                hot=np.mean([e["hot"] for e in eps]), reward=np.mean([e["reward"] for e in eps]),
                maxT=max(e["maxT"] for e in eps), lo=allT.min(), hi=allT.max())


def show(name, r):
    print(f"  {name:<34} desired {r['inDes']:.0%}  required {r['inReq']:.0%}  overheated pieces {r['hot']:.0%}"
          f"  exit {r['lo']:.0f}-{r['hi']:.0f} C  peak {r['maxT']:.0f} C  reward {r['reward']:.0f}")


REC, REC_HOLD = {"fixed": [3.4, 3.2, 2.0]}, {"fixed": [0.6, 0.6, 0.6]}
NRM = [3.847, 2.822, 1.775, 1.132, 1.799, 1.935]                                     # learned normal model
WH = [2.869, 2.088, 1.691, 1.25, 0.481, 2.804, 837.015, 910.442, 904.266]            # learned warm-holding model

print("Task 1 - one segment, one second (twin physics)")
for T0, P, kk in [(700, 1.6e6, 0.9), (900, 3.2e6, 0.2)]:
    q = P / (ZLEN / L); lo = loss(np.array(T0, float), 0.8)
    print(f"  T={T0} C  coil share {q/1e3:.0f} kW  absorbed {kk*q/1e3:.1f} kW  losses {lo/1e3:.2f} kW"
          f"  dT = {(kk*q - lo)/(M*CV):.3f} K/s   (m*Cv = {M*CV:.0f} J/K)")

print("Task 2 - R_even for a few mean absolute errors (clipped to [-2, 1])")
for mae in [0.05, 0.5, 5, 12, 50, 300]:
    print(f"  MAE {mae:>6} K -> R_even {min(1, max(-2, -math.log10(mae))):+.2f}")

print("Task 3 - PPO clipped objective for one sample, eps = 0.2 vs 0.02")
for A in [2.0, -2.0]:
    for r in [0.7, 1.0, 1.3]:
        row = []
        for e in [0.2, 0.02]:
            row.append(min(r * A, float(np.clip(r, 1 - e, 1 + e)) * A))
        print(f"  A={A:+.0f} ratio={r:.1f}:  eps 0.2 -> {row[0]:+.2f}   eps 0.02 -> {row[1]:+.2f}")

print("Task 4 - recipe vs learned models, 40 noisy episodes each")
show("recipe, normal run", evaluate(mode="normal", ctrl=REC))
show("recipe, after 540 s hold", evaluate(mode="hold", ctrl=REC, hold_ctrl=REC_HOLD))
show("learned normal model, normal run", evaluate(mode="normal", ctrl={"params": NRM}))
show("learned hold model, after hold", evaluate(mode="hold", ctrl={"params": WH[:6]}, hold_ctrl={"params": WH}))
nh = {"params": NRM + [960, 1040, 1085]}
show("normal model used through a hold", evaluate(mode="hold", ctrl={"params": NRM}, hold_ctrl=nh))
show("  ... with a hard mask at 1090 C", evaluate(mode="hold", ctrl={"params": NRM}, hold_ctrl=nh, mask=1090))

print("Task 5 - the twin is not the plant")
show("recipe on plant physics", evaluate(mode="normal", ctrl=REC, physics=PLANT))
show("learned hold model on plant", evaluate(mode="hold", ctrl={"params": WH[:6]}, hold_ctrl={"params": WH}, physics=PLANT))
