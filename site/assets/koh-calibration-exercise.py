"""Kennedy-O'Hagan calibration practice set (numpy only).

Simulator: eta(x, theta) = theta * x          (a straight-line physics model)
Reality:   zeta(x) = 0.65 x / (1 + x / 20)     (the physics bends; the model doesn't)
Field data y = zeta(x) + noise. Calibrate theta three ways:
  1. least squares, no discrepancy
  2. KOH: y = theta x + delta(x) + e, delta ~ GP(0, s^2 exp(-(x-x')^2 / (2 l^2)))
  3. KOH with physical knowledge: delta(0) = 0 and delta'(0) = 0
This is the example of Brynjarsdottir & O'Hagan (2014), simplified. Synthetic data.
Run: python3 koh-calibration-exercise.py
"""
import numpy as np

THETA_TRUE = 0.65          # slope of reality at x = 0: the physical meaning of theta here

def reality(x):
    return THETA_TRUE * x / (1 + x / 20)

def mulberry32(seed):
    """Small deterministic RNG, identical to the one in the lesson's browser sim."""
    state = seed & 0xFFFFFFFF
    def nxt():
        nonlocal state
        state = (state + 0x6D2B79F5) & 0xFFFFFFFF
        t = state
        t = ((t ^ (t >> 15)) * (t | 1)) & 0xFFFFFFFF
        t ^= (t + (((t ^ (t >> 7)) * (t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296
    return nxt

def gauss(rng):
    u, v = max(rng(), 1e-12), rng()
    return np.sqrt(-2 * np.log(u)) * np.cos(2 * np.pi * v)

def field_data(n=11, sigma=0.01, curve=1 / 20, seed=1, xmax=4.0):
    rng = mulberry32(seed)
    x = np.linspace(0.2, xmax, n)
    y = np.array([THETA_TRUE * xi / (1 + xi * curve) + sigma * gauss(rng) for xi in x])
    return x, y

def k_se(a, b, s, l):
    return s * s * np.exp(-(a[:, None] - b[None, :]) ** 2 / (2 * l * l))

def delta_cov(a, b, s, l, constrained):
    """Covariance of delta between point sets a and b; if constrained, conditioned on
    delta(0) = 0 and delta'(0) = 0 (value and slope of the discrepancy known at x = 0)."""
    K = k_se(a, b, s, l)
    if not constrained:
        return K
    def cross(p):   # cov(delta(p), [delta(0), delta'(0)])
        e = s * s * np.exp(-p ** 2 / (2 * l * l))
        return np.column_stack([e, e * p / (l * l)])
    K00 = np.diag([s * s, s * s / (l * l)])
    return K - cross(a) @ np.linalg.solve(K00, cross(b).T)

def calibrate(x, y, sigma, s=None, l=1.5, constrained=False):
    """Posterior for theta (flat prior) is Gaussian because the simulator is linear in theta.
    Returns mean, sd, and the GLS weights needed for prediction."""
    S = sigma ** 2 * np.eye(len(x))
    if s is not None:
        S = S + delta_cov(x, x, s, l, constrained)
    Si_x = np.linalg.solve(S, x)
    prec = x @ Si_x
    mean = Si_x @ y / prec
    return mean, 1 / np.sqrt(prec), S

def predict(xs, x, y, sigma, s=None, l=1.5, constrained=False):
    """Predict reality at xs: theta xs + delta(xs), integrating over theta."""
    m, sd, S = calibrate(x, y, sigma, s, l, constrained)
    if s is None:
        return m * xs, np.sqrt((sd * xs) ** 2)
    Kxs = delta_cov(xs, x, s, l, constrained)
    Kss = delta_cov(xs, xs, s, l, constrained)
    r = y - m * x
    mu = m * xs + Kxs @ np.linalg.solve(S, r)
    # variance of delta given data plus theta uncertainty propagated through (xs - Kxs S^-1 x)
    A = xs - Kxs @ np.linalg.solve(S, x)
    var = np.diag(Kss - Kxs @ np.linalg.solve(S, Kxs.T)) + (sd * A) ** 2
    return mu, np.sqrt(np.maximum(var, 0))

if __name__ == "__main__":
    x, y = field_data()
    print("Part 1: field data (11 points, x 0.2..4, noise 0.01); true slope at 0 = 0.65")
    m, sd, _ = calibrate(x, y, 0.01)
    print(f"  least squares, no discrepancy: theta = {m:.4f} +/- {sd:.4f}  -> truth is {(THETA_TRUE - m)/sd:.1f} sd away")

    print("\nPart 2: KOH with a vague GP discrepancy (l = 1.5)")
    for s in (0.05, 0.2, 1.0):
        m, sd, _ = calibrate(x, y, 0.01, s=s)
        print(f"  prior sd of delta {s:4}: theta = {m:.4f} +/- {sd:.4f}  (95% interval {m-1.96*sd:.3f}..{m+1.96*sd:.3f})")

    print("\nPart 3: KOH with delta(0) = 0 and delta'(0) = 0")
    for s in (0.05, 0.2, 1.0):
        m, sd, _ = calibrate(x, y, 0.01, s=s, constrained=True)
        print(f"  prior sd of delta {s:4}: theta = {m:.4f} +/- {sd:.4f}  (95% interval {m-1.96*sd:.3f}..{m+1.96*sd:.3f})")

    print("\nPart 4: coverage of the 95% interval for theta over 400 noise seeds")
    for label, kw in (("no discrepancy", {}), ("vague GP, s 0.2", {"s": 0.2}), ("constrained GP, s 0.2", {"s": 0.2, "constrained": True})):
        hits, widths = 0, []
        for seed in range(1, 401):
            xx, yy = field_data(seed=seed)
            m, sd, _ = calibrate(xx, yy, 0.01, **kw)
            hits += abs(m - THETA_TRUE) <= 1.96 * sd; widths.append(3.92 * sd)
        print(f"  {label:22s}: coverage {hits/400:.3f}, mean width {np.mean(widths):.4f}")

    print("\nPart 5: more data without a discrepancy just makes you more sure of the wrong answer")
    for n in (11, 41, 161):
        xx, yy = field_data(n=n)
        m, sd, _ = calibrate(xx, yy, 0.01)
        mc, sdc, _ = calibrate(xx, yy, 0.01, s=0.2, constrained=True)
        print(f"  n = {n:3d}: no delta {m:.4f} +/- {sd:.4f} | constrained KOH {mc:.4f} +/- {sdc:.4f}")

    print("\nPart 6: predicting reality inside and outside the data (x = 2 and x = 8)")
    xs = np.array([2.0, 8.0])
    print(f"  reality: {reality(xs).round(4)}")
    for label, kw in (("no discrepancy", {}), ("vague GP", {"s": 0.2}), ("constrained GP", {"s": 0.2, "constrained": True})):
        mu, sdv = predict(xs, x, y, 0.01, **kw)
        z = (reality(xs) - mu) / sdv
        print(f"  {label:15s}: x=2 {mu[0]:.4f} +/- {sdv[0]:.4f} (z {z[0]:+.1f})   x=8 {mu[1]:.4f} +/- {sdv[1]:.4f} (z {z[1]:+.1f})")
