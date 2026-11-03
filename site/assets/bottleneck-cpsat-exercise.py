"""Finite-capacity scheduling at a heat-treatment furnace with CP-SAT.

Companion to the learning-site lesson "Bottleneck scheduling: from drum-buffer-rope to CP-SAT".
Run:  python3 -m venv .venv && . .venv/bin/activate && pip install ortools
      python3 bottleneck-cpsat-exercise.py
All data are made up for teaching. Times are minutes from Monday 06:00.

Parts
  1. Infinite vs finite loading: three 8 h jobs on Monday, 16 h of furnace time a day
  2. The week's plan: CP-SAT with recipe changeovers (AddCircuit), uncuttable soaks, due dates
  3. Drum-buffer-rope: the furnace plan sets when upstream releases material (the rope)
  4. Tuesday 06:00: burner fault until 11:00 and a rush order. Repair with J5 frozen
  5. The price of the frozen order: the same repair without it
  6. An LLM drafts constraints from plain language; a validator and the solver decide
  7. Data quality: actual soak times and double-counted shift overlap
"""
from ortools.sat.python import cp_model

DAY, OPEN = 1440, 960            # the furnace is staffed 06:00-22:00: 16 h a day
DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"]
TEMP = {"CARB": 925, "NORM": 900, "HARD": 860}   # recipe -> furnace temperature, C


def changeover(a, b):
    """Minutes to change the furnace from recipe a to recipe b. Heating is faster than cooling."""
    if a == b:
        return 0
    return 60 if TEMP[b] > TEMP[a] else 120


def clock(t):
    d, m = divmod(t, DAY)
    h, mm = divmod(m + 6 * 60, 60)
    if h >= 24:
        d, h = d + 1, h - 24
    return f"{DAYS[d]} {h:02d}:{mm:02d}"


def parse(s):
    d, hm = s.split()
    h, m = map(int, hm.split(":"))
    return DAYS.index(d) * DAY + (h - 6) * 60 + m


# id, recipe, soak minutes, due, weight
JOBS = [
    ("J1", "CARB", 480, parse("Mon 22:00"), 1),
    ("J2", "HARD", 240, parse("Mon 22:00"), 1),
    ("J3", "CARB", 360, parse("Tue 22:00"), 1),
    ("J4", "NORM", 180, parse("Tue 22:00"), 1),
    ("J5", "HARD", 240, parse("Wed 22:00"), 1),
    ("J6", "CARB", 420, parse("Thu 22:00") - DAY, 1),   # due Wed 22:00
]


def solve(jobs, *, ready=0, init="HARD", days=4, open_min=OPEN, down=(), first=None,
          old=None, seconds=10.0):
    """Schedule jobs on one furnace. Returns (status, plan dict, stats).

    jobs   : list of (id, recipe, minutes, due, weight)
    ready  : earliest time anything can start; init: recipe in the furnace at `ready`
    down   : list of (from, to) outages; first: job id that must run first (frozen)
    old    : {id: old_end} -> penalise moving jobs away from the old plan (repair)
    """
    m = cp_model.CpModel()
    H = days * DAY
    S, E, I, T = {}, {}, {}, {}
    for j, r, p, due, w in jobs:
        S[j] = m.new_int_var(ready, H, f"s_{j}")
        E[j] = m.new_int_var(ready, H, f"e_{j}")
        I[j] = m.new_interval_var(S[j], p, E[j], f"i_{j}")     # soak is one uncuttable block
        T[j] = m.new_int_var(0, H, f"t_{j}")
        m.add(T[j] >= E[j] - due)                               # tardiness = max(0, end - due)
    # calendar: closed nights and outages are fixed intervals the soaks cannot overlap
    closed = [m.new_fixed_size_interval_var(d * DAY + open_min, DAY - open_min, f"night{d}")
              for d in range(days)]
    closed += [m.new_fixed_size_interval_var(a, b - a, f"down{k}") for k, (a, b) in enumerate(down)]
    m.add_no_overlap(list(I.values()) + closed)
    # sequence-dependent changeovers with a circuit: node 0 is "the furnace before/after the run"
    idx = {j: k + 1 for k, (j, *_) in enumerate(jobs)}
    rec = {j: r for j, r, *_ in jobs}
    arcs, co_terms, lit = [], [], {}
    for j in idx:
        a = m.new_bool_var(f"first_{j}")
        arcs.append((0, idx[j], a)); lit[(None, j)] = a
        m.add(S[j] >= ready + changeover(init, rec[j])).only_enforce_if(a)
        co_terms.append(changeover(init, rec[j]) * a)
        z = m.new_bool_var(f"last_{j}")
        arcs.append((idx[j], 0, z))
        for k in idx:
            if k == j:
                continue
            b = m.new_bool_var(f"{j}_then_{k}")
            arcs.append((idx[j], idx[k], b)); lit[(j, k)] = b
            m.add(S[k] >= E[j] + changeover(rec[j], rec[k])).only_enforce_if(b)
            co_terms.append(changeover(rec[j], rec[k]) * b)
    m.add_circuit(arcs)
    if first:
        m.add(lit[(None, first)] == 1)
    wtard = sum(w * T[j] for j, r, p, due, w in jobs)
    obj = 1000 * wtard + sum(co_terms)
    dev = None
    if old:
        devs = []
        for j, oe in old.items():
            if j in E:
                d = m.new_int_var(0, H, f"dev_{j}")
                m.add_abs_equality(d, E[j] - oe)
                devs.append(d)
        dev = sum(devs)
        obj += dev
    m.minimize(obj)
    sv = cp_model.CpSolver()
    sv.parameters.max_time_in_seconds = seconds
    sv.parameters.num_workers = 1        # one worker: the same answer every run
    sv.parameters.random_seed = 7
    st = sv.solve(m)
    if st not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return sv.status_name(st), None, None
    plan = {j: (sv.value(S[j]), sv.value(E[j])) for j, *_ in jobs}
    stats = dict(wtard=sum(w * sv.value(T[j]) for j, r, p, due, w in jobs),
                 co=int(sum(changeover(a, b) for a, b in pairs(plan, rec, init))),
                 dev=(sv.value(dev) if old else 0), status=sv.status_name(st),
                 ms=sv.wall_time * 1000, branches=sv.num_branches)
    return sv.status_name(st), plan, stats


def pairs(plan, rec, init):
    seq = sorted(plan, key=lambda j: plan[j][0])
    prev = init
    for j in seq:
        yield prev, rec[j]
        prev = rec[j]


def show(plan, jobs, init, note=""):
    info = {j: (r, p, due, w) for j, r, p, due, w in jobs}
    print(f"  {'job':4} {'recipe':6} {'start':10} {'end':10} {'due':10} late")
    for j in sorted(plan, key=lambda j: plan[j][0]):
        s, e = plan[j]
        r, p, due, w = info[j]
        late = max(0, e - due) / 60
        print(f"  {j:4} {r} {TEMP[r]} {clock(s):10} {clock(e):10} {clock(due):10} "
              f"{'on time' if late == 0 else f'{late:.0f} h' + (f' x{w}' if w > 1 else '')}")
    if note:
        print("  " + note)


def main():
    print(f"ortools {__import__('ortools').__version__}")

    # ---------------------------------------------------------------- Part 1
    print("\nPart 1: infinite vs finite loading, three 8 h jobs released Monday")
    mon = [("A", "CARB", 480, parse("Mon 22:00"), 1), ("B", "CARB", 480, parse("Tue 22:00"), 1),
           ("C", "CARB", 480, parse("Tue 22:00"), 1)]
    load = sum(p for _, _, p, _, _ in mon) / 60
    print(f"  infinite: all three booked on Monday -> load {load:.0f} h on 16 h = {load / 16:.0%}; "
          f"plan says all finish Monday")
    st, plan, stats = solve(mon, init="CARB", days=3)
    show(plan, mon, "CARB", "finite: two fit Monday, one moves to Tuesday; anything downstream of it moves too")

    # ---------------------------------------------------------------- Part 2
    print("\nPart 2: the week's plan (6 batches, 3 recipes, furnace last ran HARD on Friday)")
    edd = sorted(JOBS, key=lambda x: (x[3], x[0]))
    print("  hand rule, earliest due date first:", " ".join(j for j, *_ in edd))
    st, base, stats = solve(JOBS, init="HARD")
    show(base, JOBS, "HARD")
    print(f"  {stats['status']}: weighted lateness {stats['wtard'] / 60:.0f} h, changeovers "
          f"{stats['co'] / 60:.0f} h, solve {stats['ms']:.0f} ms")

    # ---------------------------------------------------------------- Part 3
    print("\nPart 3: the rope. Release each batch to upstream machining one buffer (24 h) before its furnace start")
    for j in sorted(base, key=lambda j: base[j][0]):
        print(f"  {j}: release {clock(base[j][0] - DAY)} -> furnace {clock(base[j][0])}")
    print("  releasing earlier only builds a pile in front of the furnace; later starves it")

    # ---------------------------------------------------------------- Part 4
    print("\nPart 4: Tuesday 06:00. Burner fault until 11:00; rush order R (HARD, 4 h, due Tue 22:00, weight 3)")
    t0, fix = parse("Tue 06:00"), parse("Tue 11:00")
    left = [x for x in JOBS if base[x[0]][0] >= t0]
    rush = ("R", "HARD", 240, parse("Tue 22:00"), 3)
    todo = left + [rush]
    old = {j: base[j][1] for j, *_ in left}
    print("  still to run:", " ".join(j for j, *_ in todo), "| J5 is loaded and the furnace is at 860 C, so J5 is frozen as first")
    st, rep, stats = solve(todo, ready=fix, init="HARD", first="J5", old=old)
    show(rep, todo, "HARD")
    print(f"  {stats['status']}: weighted lateness {stats['wtard'] / 60:.0f} h, changeovers {stats['co'] / 60:.0f} h, "
          f"moved from old plan {stats['dev'] / 60:.0f} h in total, solve {stats['ms']:.0f} ms")
    frozen_cost = stats["wtard"]

    # ---------------------------------------------------------------- Part 5
    print("\nPart 5: the same repair if J5 could be unloaded (no frozen order)")
    st, rep2, stats2 = solve(todo, ready=fix, init="HARD", old=old)
    show(rep2, todo, "HARD")
    print(f"  {stats2['status']}: weighted lateness {stats2['wtard'] / 60:.0f} h vs {frozen_cost / 60:.0f} h frozen. "
          f"The frozen order costs {(frozen_cost - stats2['wtard']) / 60:.0f} weighted hours")

    # ---------------------------------------------------------------- Part 6
    print("\nPart 6: an LLM drafts constraints; code validates; the solver decides")
    ids = {j for j, *_ in todo}

    def validate(draft):
        errs = []
        for c in draft:
            k = c.get("type")
            if k == "job":
                if c["recipe"] not in TEMP:
                    errs.append(f"unknown recipe {c['recipe']!r} (known: {', '.join(TEMP)})")
                if not 0 < c["hours"] * 60 <= OPEN:
                    errs.append(f"{c['id']}: {c['hours']} h soak cannot fit one 16 h day, and soaks cannot be split")
            elif k in ("first", "finish_by"):
                if c["job"] not in ids:
                    errs.append(f"unknown job {c['job']!r}")
            else:
                errs.append(f"unknown constraint type {k!r}")
        return errs

    text = "Rush for the gear shop: harden at 860 for 4 hours, due Tue 10 pm, top priority. J5 is already loaded, run it first."
    drafts = {
        "draft A": [{"type": "job", "id": "R", "recipe": "HARDEN_850", "hours": 40},
                    {"type": "first", "job": "J5"}],
        "draft B": [{"type": "job", "id": "R", "recipe": "HARD", "hours": 4},
                    {"type": "first", "job": "J5"}, {"type": "finish_by", "job": "J3", "at": "Tue 12:00"}],
        "draft C": [{"type": "job", "id": "R", "recipe": "HARD", "hours": 4},
                    {"type": "first", "job": "J5"}],
    }
    print(f"  request: {text}")
    for name, d in drafts.items():
        errs = validate(d)
        if errs:
            print(f"  {name}: rejected before solving: " + "; ".join(errs))
            continue
        fb = [c for c in d if c["type"] == "finish_by"]
        jobs = left + [rush]
        if fb:
            c = fb[0]
            jobs = [(j, r, p, min(due, parse(c["at"])) if j == c["job"] else due, w) for j, r, p, due, w in jobs]
            # a hard deadline: give the job a huge weight and check it is met
            st, pl, s = solve([(j, r, p, due, 10**4 if j == c["job"] else w) for j, r, p, due, w in jobs],
                              ready=fix, init="HARD", first="J5")
            miss = pl[c["job"]][1] - parse(c["at"])
            print(f"  {name}: valid, but J3 cannot finish by {c['at']}: earliest end {clock(pl['J3'][1])} "
                  f"({miss / 60:.0f} h short). Report it to the planner; do not drop the constraint silently")
            continue
        st, pl, s = solve(jobs, ready=fix, init="HARD", first="J5", old=old)
        print(f"  {name}: valid; solver {s['status']}, weighted lateness {s['wtard'] / 60:.0f} h, same plan as Part 4: "
              f"{pl == rep}")

    # ---------------------------------------------------------------- Part 7
    print("\nPart 7: data quality")
    actual = {"CARB": 1.10, "NORM": 1.0, "HARD": 1.0}
    real = [(j, r, int(p * actual[r]), due, w) for j, r, p, due, w in todo]
    print("  actual carburising soaks run 10% over standard (heavier loads); the Part 4 plan, timed with actuals:")
    t, prev, slips = fix, "HARD", []
    for j in sorted(rep, key=lambda j: rep[j][0]):
        r, p = next((r, p) for jj, r, p, *_ in real if jj == j)
        t += changeover(prev, r)
        d = t // DAY
        if t % DAY + p > OPEN:            # does not fit before 22:00: next morning
            t = (d + 1) * DAY
        planned_end = rep[j][1]
        t += p
        if t > planned_end:
            slips.append((j, (t - planned_end) / 60, clock(t)))
        prev = r
    for j, h, at in slips:
        print(f"    {j} ends {at}, {h:.1f} h later than planned")
    st, rr, sr = solve(real, ready=fix, init="HARD", first="J5", old=old)
    print(f"  re-solved with actual times: weighted lateness {sr['wtard'] / 60:.0f} h (vs {frozen_cost / 60:.0f} h planned)")
    print("  shift overlap: A 06:00-15:00 and B 14:00-22:00 summed as 9 + 8 = 17 h a day (the real span is 16 h)")
    st, ph, sp = solve(todo, ready=fix, init="HARD", first="J5", old=old, open_min=OPEN + 60)
    show(ph, todo, "HARD", f"phantom-calendar plan (standard times): weighted lateness {sp['wtard'] / 60:.0f} h "
         f"vs {frozen_cost / 60:.0f} h on the true calendar")
    over = [j for j, (s, e) in ph.items() if e % DAY > OPEN]
    print(f"  batches that only fit by using the phantom hour: {', '.join(over) if over else 'none'}"
          " -> on the floor they cannot finish by 22:00 and move to the next morning")


if __name__ == "__main__":
    main()
