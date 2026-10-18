"""
Automation bias in accept/decline review: practice set.
ILLUSTRATIVE numbers (made up: not plant data, and not the Beck et al. 2026 results). numpy only.
Run:  python3 autobias-exercise.py

A recommender writes heat-treat cards. Some are wrong: an "obvious" slip (wrong furnace, swapped digits)
or a "subtle" error (needs process knowledge). Six reviewers with different trust accept or decline.
Declining costs one tap (effort 0) up to "type the correct value and a reason" (effort 1).
Same model as autobias-sim.js on the lesson page; the random numbers differ, so the exact outputs differ.
"""
import numpy as np

TRUST = np.array([0.15, 0.30, 0.45, 0.55, 0.70, 0.85])   # R1..R6, 0 = sceptic
CAP = {"obvious": 0.92, "subtle": 0.50}                    # best-case catch rate per error type
TRUST_PULL, EFFORT_PULL, FALSE_FLAG = 0.55, 0.30, 0.14


def p_decline(wrong, subtle, trust, effort):
    """P(decline). Wrong cards: catch falls with trust and with decline effort. Right cards: false flags."""
    cap = np.where(subtle, CAP["subtle"], CAP["obvious"])
    p_wrong = cap * (1 - TRUST_PULL * trust) * (1 - EFFORT_PULL * effort)
    p_right = FALSE_FLAG * (1 - 0.7 * trust) * (1 - 0.5 * effort)
    return np.where(wrong, p_wrong, p_right)


def week(rng, n=1000, err=0.15, subtle=0.5, shift=0.0, effort=0.0, audit=0.1, easy_audit=False):
    """One block of cards plus seeded audit cards (half known-wrong, half known-right)."""
    r = rng.integers(0, 6, n)
    t = np.clip(TRUST[r] + shift, 0, 1)
    wrong = rng.random(n) < err
    sub = rng.random(n) < subtle
    dec = rng.random(n) < p_decline(wrong, sub, t, effort)
    ns = int(round(n * audit)); nw = (ns + 1) // 2; nr = ns - nw
    ra = rng.integers(0, 6, nw); sa = (rng.random(nw) < subtle) & (not easy_audit)
    caught = rng.random(nw) < p_decline(np.ones(nw, bool), sa, np.clip(TRUST[ra] + shift, 0, 1), effort)
    rr = rng.integers(0, 6, nr)
    flagged = rng.random(nr) < p_decline(np.zeros(nr, bool), np.zeros(nr, bool), np.clip(TRUST[rr] + shift, 0, 1), effort)
    return dict(r=r, wrong=wrong, sub=sub, dec=dec, caught=caught, flagged=flagged)


def summary(w):
    acc = 1 - w["dec"].mean(); truth = 1 - w["wrong"].mean()
    catch = w["dec"][w["wrong"]].mean()
    c_hat, f_hat = w["caught"].mean(), w["flagged"].mean()
    e_hat = np.clip((w["dec"].mean() - f_hat) / (c_hat - f_hat), 0, 1)
    return acc, truth, catch, c_hat, f_hat, 1 - e_hat


def wilson(k, n, z=1.645):
    p = k / n; d = 1 + z * z / n; c = (p + z * z / (2 * n)) / d
    h = z * np.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return c - h, c + h


if __name__ == "__main__":
    print("Task 1: acceptance vs truth vs catch, as decline effort rises (mean of 300 blocks of 1,000 cards)")
    for eff, name in [(0, "one tap"), (0.5, "tap + reason"), (1, "typed correction")]:
        s = np.array([summary(week(np.random.default_rng(100 + i), effort=eff))[:3] for i in range(300)]).mean(0)
        print(f"  {name:17s} accept {s[0]:.3f}  true accuracy {s[1]:.3f}  catch rate {s[2]:.3f}")

    print("\nTask 2: per-reviewer profile (one block, one tap, seed 7)")
    w = week(np.random.default_rng(7))
    for i in range(6):
        m = w["r"] == i
        print(f"  R{i+1} trust {TRUST[i]:.2f}  accept {1 - w['dec'][m].mean():.3f}  catch {w['dec'][m & w['wrong']].mean():.3f}  ({(m & w['wrong']).sum()} wrong cards)")

    print("\nTask 3: seeded audit (100 known-answer cards per block)")
    w = week(np.random.default_rng(7)); acc, truth, catch, c_hat, f_hat, a_hat = summary(w)
    lo, hi = wilson(w["caught"].sum(), w["caught"].size)
    print(f"  one block: true catch {catch:.3f}; audit {w['caught'].sum()}/{w['caught'].size} = {c_hat:.3f} (90% {lo:.3f}-{hi:.3f}); false flags {w['flagged'].sum()}/{w['flagged'].size}")
    print(f"  one block: accept {acc:.3f}, true accuracy {truth:.3f}, audit-corrected accuracy {a_hat:.3f}")
    a = np.array([summary(week(np.random.default_rng(500 + i)))[5] for i in range(300)])
    print(f"  300 blocks: audit-corrected accuracy {a.mean():.3f} +/- {a.std(ddof=1):.3f}")

    print("\nTask 4: what if every planted error is an easy one?")
    for easy in (False, True):
        s = np.array([summary(week(np.random.default_rng(900 + i), easy_audit=easy)) for i in range(300)]).mean(0)
        print(f"  easy_audit={easy!s:5s}  true catch {s[2]:.3f}  audit says {s[3]:.3f}  corrected accuracy {s[5]:.3f} (truth {s[1]:.3f})")

    print("\nTask 5: accept as a bandit reward")
    # Two arms for 'hardness high': C 'leave as is' and B 'shorten soak 10 min'. Verified in-spec rates:
    good = {"C": 0.30, "B": 0.80}
    rng = np.random.default_rng(11); n = 4000
    arm = np.where(rng.random(n) < 0.5, "C", "B")
    ok = rng.random(n) < np.vectorize(good.get)(arm)
    t = TRUST[rng.integers(0, 6, n)]
    # reviewers accept 'leave as is' readily (status-quo, no work); a change card is declined more when effort is high
    p_acc = np.where(arm == "C", 0.85 + 0.10 * t, 0.45 + 0.35 * t + 0.15 * ok)
    accepted = rng.random(n) < p_acc
    for a in ("C", "B"):
        m = arm == a
        print(f"  arm {a}: accept-as-reward {accepted[m].mean():.3f}   verified-outcome reward {(accepted & ok)[m].mean():.3f}   in-spec if run {ok[m].mean():.3f}")
    print("  A learner rewarded on accepts prefers C; one rewarded on verified outcomes prefers B.")
