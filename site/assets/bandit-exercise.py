"""
Contextual bandits for operator accept/decline loops: practice set.
ILLUSTRATIVE heat-treat numbers (made up, not plant data). numpy only. Run:  python bandit-exercise.py

Six contexts (last hardness band x load size), four arms:
  A soak -5 C, B soak -10 min, C leave as is, D soak -20 C (outside the safe window).
An OLD rule shows cards; operators accept or decline; accepted cards run and get verified.
Question: how would a NEW policy do, judged only from the old log?
"""
import numpy as np

CONTEXTS = ["high/light", "high/heavy", "on/light", "on/heavy", "low/light", "low/heavy"]
ARMS = ["A", "B", "C", "D"]
SAFE = np.array([True, True, True, False])
GOOD = np.array([[.80, .65, .35, .70], [.60, .80, .30, .75], [.55, .50, .85, .30],
                 [.50, .55, .80, .25], [.25, .30, .55, .10], [.20, .35, .60, .10]])
MODEL = GOOD.copy(); MODEL[:2, 3] = 0.9            # the new model over-rates D when hardness is high
OLD = np.array([.25, .15, .60, .00])               # old rule: same for every context, never shows D


def accept_prob(sq=0.15):
    """P(accept | x, a): better arms get accepted more, plus a status-quo bonus for C."""
    p = 0.3 + 0.5 * GOOD
    p[:, 2] += sq
    return np.minimum(p, 1.0)


def new_policy(g=0.8, safe_only=True):
    """Share g on the model's best allowed arm, the rest spread over the other allowed arms."""
    allowed = np.tile(SAFE if safe_only else np.ones(4, bool), (6, 1))
    pi = np.zeros((6, 4))
    for x in range(6):
        scores = np.where(allowed[x], MODEL[x], -1)
        best = scores.argmax()
        others = allowed[x].sum() - 1
        pi[x, allowed[x]] = (1 - g) / others
        pi[x, best] = g
    return pi


def value(pi, sq=0.15):
    """True value: P(card accepted AND batch verified in spec), contexts equally likely."""
    return float((pi * accept_prob(sq) * GOOD).sum(axis=1).mean())


def make_log(rng, n=1000, sq=0.15):
    """What a good log row holds: context, arm shown, propensity, accepted, verified outcome."""
    x = rng.integers(0, 6, n)
    a = rng.choice(4, size=n, p=OLD)
    acc = rng.random(n) < accept_prob(sq)[x, a]
    r = acc & (rng.random(n) < GOOD[x, a])
    return dict(x=x, a=a, p=OLD[a], acc=acc.astype(float), r=r.astype(float))


def estimates(log, pi):
    w = pi[log["x"], log["a"]] / log["p"]
    return dict(accept_rate=log["acc"].mean(), worked_rate=log["r"].mean(),
                ips=(w * log["r"]).mean(),
                guessed=((pi[log["x"], log["a"]] / (1 / 3)) * log["r"]).mean(),
                ess=w.sum() ** 2 / (w ** 2).sum())


rng = np.random.default_rng(7)

print("Task 1-2: one log of 1000 cards, new policy g = 0.8, safe arms only")
pi = new_policy(0.8)
log = make_log(rng)
e = estimates(log, pi)
print(f"  true value of new policy  {value(pi):.3f}   (old policy {value(np.tile(OLD, (6, 1))):.3f})")
for k in ["accept_rate", "worked_rate", "ips", "guessed"]:
    print(f"  {k:<12} {e[k]:.3f}")
print(f"  effective sample size {e['ess']:.0f} of 1000")

print("\nTask 3: repeat 300 logs. Bias = mean - truth; spread = sd")
for label, g, safe in [("g=0.8 safe", 0.8, True), ("g=0.95 safe", 0.95, True), ("g=0.4 safe", 0.4, True), ("g=0.8 UNSAFE allowed", 0.8, False)]:
    pi = new_policy(g, safe)
    reps = np.array([[estimates(make_log(rng), pi)[k] for k in ["accept_rate", "ips", "guessed"]] for _ in range(300)])
    m, s = reps.mean(0), reps.std(0, ddof=1)
    print(f"  {label:<22} truth {value(pi):.3f} | accept {m[0]:.3f} | IPS {m[1]:.3f} +/- {s[1]:.3f} | guessed-p {m[2]:.3f}")

print("\nTask 4: how much of the new policy lands on arms the old log never shows?")
for safe in [False, True]:
    pi = new_policy(0.8, safe)
    hole = (pi[:, OLD == 0]).sum(1).mean()
    print(f"  safe_only={safe!s:<5}  share on never-logged arms {hole:.2f}")

print("\nTask 5: decline -> 'what would you do instead?' (asked 80% light loads, 30% heavy)")
log = make_log(rng, n=5000)
dec = log["acc"] == 0
heavy = log["x"] % 2 == 1
asked = dec & (rng.random(5000) < np.where(heavy, 0.3, 0.8))
best_safe = GOOD[:, :3].argmax(1)[log["x"]]
answer = np.where(rng.random(5000) < 0.6, best_safe, 2)
print(f"  declines {dec.sum()}, heavy share of declines {heavy[dec].mean():.2f}, heavy share of answers {heavy[asked].mean():.2f}")
print(f"  answers saying C (leave as is) {(answer[asked] == 2).mean():.2f}; answers = true best safe arm {(answer[asked] == best_safe[asked]).mean():.2f}")
for x in range(6):
    m = asked & (log["x"] == x)
    counts = np.bincount(answer[m], minlength=3)
    print(f"  {CONTEXTS[x]:<11} answers A/B/C {counts}   true best {ARMS[GOOD[x, :3].argmax()]}")
