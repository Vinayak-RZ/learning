"""Validation ladder on synthetic furnace-batch data.

Shows how the same model scores very differently under a random split,
a batch-grouped split, and a time-ordered split -- and how picking
hyperparameters on the test fold inflates the number again.

Needs: numpy, scikit-learn  (pip install numpy scikit-learn)
Runs in a few seconds. Everything is synthetic; no real plant data.
"""
import numpy as np
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import Ridge
from sklearn.model_selection import KFold, GroupKFold, TimeSeriesSplit, cross_val_score

rng = np.random.default_rng(7)
N_BATCH, PER = 60, 20                      # 60 furnace batches, 20 parts each

# --- Build the data ---------------------------------------------------------
batch = np.repeat(np.arange(N_BATCH), PER)              # batch id, also time order
temper_C = rng.uniform(450, 650, N_BATCH * PER)          # per-part setpoint
time_min = rng.uniform(60, 180, N_BATCH * PER)
carbon = rng.normal(0.40, 0.03, N_BATCH * PER)
# Every batch has a hidden effect (atmosphere, load, quench) we never measure...
batch_effect = rng.normal(0, 2.0, N_BATCH)
# ...but each batch also leaves a fingerprint in a logged signal (a thermocouple
# offset that is constant within the batch). It carries batch identity, not physics.
tc_offset = rng.normal(0, 1, N_BATCH)
drift = np.linspace(0, -2.5, N_BATCH)                    # slow furnace ageing

# Tempering response is non-linear: hardness falls along an S-curve in the
# Hollomon-Jaffe parameter P = T_K * (20 + log10(t_hours)) / 1000.
P = (temper_C + 273.15) * (20 + np.log10(time_min / 60)) / 1000
soft = 1 / (1 + np.exp(-(P - 16.4) / 0.35))
hardness = (55 + 40 * (carbon - 0.40) - 8 * soft * (1 + 4 * (carbon - 0.40))
            + batch_effect[batch] + drift[batch]
            + rng.normal(0, 0.8, N_BATCH * PER))         # HRC-like units
X = np.column_stack([temper_C, time_min, carbon, tc_offset[batch]])
y = hardness

rf = RandomForestRegressor(n_estimators=200, min_samples_leaf=2, random_state=0, n_jobs=-1)
ridge = Ridge(alpha=1.0)

def r2(model, cv, groups=None, Xm=X):
    return cross_val_score(model, Xm, y, cv=cv, groups=groups, scoring="r2").mean()

print("Part 1  Same random forest, three ways to split")
a = r2(rf, KFold(5, shuffle=True, random_state=0))
b = r2(rf, GroupKFold(5), groups=batch)
c = r2(rf, TimeSeriesSplit(5))          # rows are already in batch/time order
print(f"  random KFold (parts from one batch on both sides)  R2 = {a:.3f}")
print(f"  GroupKFold by batch (unseen batches)                R2 = {b:.3f}")
print(f"  TimeSeriesSplit (train past, test future)           R2 = {c:.3f}")

print("Part 2  Drop the batch fingerprint column")
Xn = X[:, :3]
print(f"  random KFold without tc_offset                      R2 = {r2(rf, KFold(5, shuffle=True, random_state=0), Xm=Xn):.3f}")
print(f"  GroupKFold  without tc_offset                       R2 = {r2(rf, GroupKFold(5), groups=batch, Xm=Xn):.3f}")

print("Part 3  Tree ensemble vs linear baseline (grouped split)")
print(f"  Ridge  GroupKFold                                   R2 = {r2(ridge, GroupKFold(5), groups=batch):.3f}")
print(f"  Forest GroupKFold                                   R2 = {b:.3f}")

print("Part 4  Tuning on the test set")
# Hold out the last 12 batches as 'test'. Try 8 leaf sizes and keep the best on test.
tr, te = batch < 48, batch >= 48
scores = {}
for leaf in [1, 2, 5, 10, 20, 40, 80, 160]:
    m = RandomForestRegressor(n_estimators=150, min_samples_leaf=leaf, random_state=0, n_jobs=-1)
    m.fit(X[tr], y[tr]); scores[leaf] = m.score(X[te], y[te])
best = max(scores, key=scores.get)
# Honest version: choose leaf size by grouped CV inside the training batches only.
inner = {leaf: cross_val_score(RandomForestRegressor(n_estimators=150, min_samples_leaf=leaf, random_state=0, n_jobs=-1),
                               X[tr], y[tr], cv=GroupKFold(4), groups=batch[tr], scoring="r2").mean()
         for leaf in scores}
honest = max(inner, key=inner.get)
print(f"  picked on test:  leaf={best:<4d} test R2 = {scores[best]:.3f}  (optimistic)")
print(f"  picked by inner grouped CV: leaf={honest:<4d} test R2 = {scores[honest]:.3f}")
