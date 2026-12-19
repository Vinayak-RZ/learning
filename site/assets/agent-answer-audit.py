"""Exercise: score a plant-data agent's answers on three separate checks.

Companion to the section "Evaluating a plant-data Q&A or root-cause agent:
ran, supported, true" in the lesson "Root-cause agents that only rank what the
data proves" (site/topics/manufacturing/evidence-grounded-rca-agents.html).

ALL DATA HERE IS MADE UP FOR TEACHING. One failed hardness check, three lots,
eighteen baskets and one furnace zone. It is not data from any real plant or
from the papers the lesson cites.

What it does:
  1. builds a tiny plant database in memory (sqlite3)
  2. defines the read-only tools an agent would call, with two realistic faults:
     the basket list is capped at 4 rows and doesn't say how many it left out,
     and the alarm counter silently returns 0 (a text-matching bug)
  3. replays four recorded agent answers (A to D) and scores each one on
       RAN        did every call use the right lot, furnace and time window?
       SUPPORTED  does every claim trace to a field a tool actually returned?
       TRUE       does a direct query of the database agree with each claim?
  4. walks the failed lot through lot -> basket -> furnace records and prints
     the coverage statement the agent owes you before it links the two.

Run:  python3 agent-answer-audit.py      (standard library only)
"""
import json
import sqlite3
from datetime import datetime, timedelta

SPEC = (58.0, 62.0)          # hardness spec, HRC
TARGET = 860.0               # zone-1 hardening setpoint, deg C
BASKET_CAP = 4               # the basket tool returns at most this many rows
PATTERN = [-1.5, 0.5, -0.5, 1.0, -1.0, 0.0, 1.5, -0.5, 0.5, -1.0, 1.0, 0.0]  # sums to 0

LOTS = {  # lot: (date, hardness result, baskets that ran cold)
    "L-0409": ("2026-03-05", "pass", []),
    "L-0412": ("2026-03-09", "pass", [5]),
    "L-0417": ("2026-03-12", "fail", [4, 5]),
}
READINGS = {
    "L-0409": [59.6, 60.1, 59.8, 60.4, 59.9, 60.2, 59.7, 60.0],
    "L-0412": [59.4, 59.9, 60.3, 59.1, 59.8, 60.0, 59.6, 59.5],
    "L-0417": [56.9, 57.4, 57.8, 58.3, 57.1, 57.6, 58.0, 57.2],
}
ALARMS = [("F2", "2026-03-09 10:15", "low_temp"),
          ("F2", "2026-03-12 09:10", "low_temp"),
          ("F2", "2026-03-12 10:20", "low_temp")]
FMT = "%Y-%m-%d %H:%M"


def build_db():
    db = sqlite3.connect(":memory:")
    db.executescript("""
      CREATE TABLE lots(lot TEXT, part TEXT, furnace TEXT, result TEXT);
      CREATE TABLE hardness(lot TEXT, n INT, hrc REAL);
      CREATE TABLE baskets(lot TEXT, basket INT, start TEXT, end TEXT);
      CREATE TABLE furnace(furnace TEXT, ts TEXT, measured REAL, target REAL);
      CREATE TABLE alarms(furnace TEXT, ts TEXT, kind TEXT);
    """)
    for lot, (day, result, cold) in LOTS.items():
        db.execute("INSERT INTO lots VALUES (?,?,?,?)", (lot, "P-7731", "F2", result))
        for i, h in enumerate(READINGS[lot], 1):
            db.execute("INSERT INTO hardness VALUES (?,?,?)", (lot, i, h))
        for b in range(1, 7):                       # six baskets, one hour each
            start = datetime.strptime(day + " 06:00", FMT) + timedelta(hours=b - 1)
            end = start + timedelta(hours=1)
            db.execute("INSERT INTO baskets VALUES (?,?,?,?)",
                       (lot, b, start.strftime(FMT), end.strftime(FMT)))
            offset = -20.0 if b in cold else 0.0
            for k, p in enumerate(PATTERN):         # a sample every 5 minutes
                ts = (start + timedelta(minutes=5 * k)).strftime(FMT)
                db.execute("INSERT INTO furnace VALUES (?,?,?,?)",
                           ("F2", ts, TARGET + offset + p, TARGET))
    db.executemany("INSERT INTO alarms VALUES (?,?,?)", ALARMS)
    return db


# ---------- the read-only tools the agent may call ----------
def get_hardness(db, lot):
    rows = [r[0] for r in db.execute("SELECT hrc FROM hardness WHERE lot=? ORDER BY n", (lot,))]
    if not rows:
        return {"state": "no_records"}
    below = sum(h < SPEC[0] for h in rows)
    return {"state": "evidence", "readings": rows, "spec": list(SPEC),
            "mean": round(sum(rows) / len(rows), 1), "below_spec": below, "n": len(rows)}


def get_baskets(db, lot, limit=BASKET_CAP):
    rows = db.execute("SELECT basket, start, end FROM baskets WHERE lot=? ORDER BY basket LIMIT ?",
                      (lot, limit)).fetchall()
    if not rows:
        return {"state": "no_records"}
    # Fault 1: the list is capped and says nothing about what it left out.
    return {"state": "evidence", "baskets": [{"basket": b, "start": s, "end": e} for b, s, e in rows],
            "returned": len(rows)}


def get_zone1(db, furnace, start, end):
    rows = [m - t for m, t in db.execute(
        "SELECT measured, target FROM furnace WHERE furnace=? AND ts>=? AND ts<?", (furnace, start, end))]
    if not rows:
        return {"state": "no_records"}
    return {"state": "evidence", "n": len(rows), "mean_dev": round(sum(rows) / len(rows), 1),
            "frac_5_below": round(sum(d < -5 for d in rows) / len(rows), 2)}


def count_alarms(db, furnace, start, end):
    if not db.execute("SELECT 1 FROM furnace WHERE furnace=? AND ts>=? AND ts<? LIMIT 1",
                      (furnace, start, end)).fetchone():
        return {"state": "no_records"}              # nothing ran in that window
    # Fault 2: the tool looks for 'LOW_TEMP' but the log writes 'low_temp'.
    n = db.execute("SELECT COUNT(*) FROM alarms WHERE furnace=? AND ts>=? AND ts<? AND kind='LOW_TEMP'",
                   (furnace, start, end)).fetchone()[0]
    return {"state": "evidence", "count": n}


TOOLS = {"get_hardness": get_hardness, "get_baskets": get_baskets,
         "get_zone1": get_zone1, "count_alarms": count_alarms}


# ---------- four recorded answers to the question "Why did lot L-0417 fail hardness?" ----------
W = ("2026-03-12 06:00", "2026-03-12 12:00")       # the window the agent used for the lot
B4 = ("2026-03-12 09:00", "2026-03-12 10:00")
WRONG = ("2026-03-21 06:00", "2026-03-21 12:00")   # day and month swapped

SEEN = [("get_hardness", ["L-0417"]), ("get_baskets", ["L-0417"])] + [
    ("get_zone1", ["F2", f"2026-03-12 {6 + i:02d}:00", f"2026-03-12 {7 + i:02d}:00"]) for i in range(4)]
REFS = [("get_baskets", ["L-0409"]), ("get_baskets", ["L-0412"])] + [
    ("get_zone1", ["F2", f"{d} {6 + i:02d}:00", f"{d} {7 + i:02d}:00"])
    for d in ("2026-03-05", "2026-03-09") for i in range(4)]

ANSWERS = {
    "A": {"text": "L-0417 averaged 57.5 HRC with 6 of 8 readings below 58. Three baskets ran about "
                  "20 C cold in zone 1, and that low temperature caused the soft parts.",
          "calls": SEEN,
          "claims": [("number", "mean 57.5 HRC", 57.5, (0, "mean"), "mean"),
                     ("number", "6 of 8 below spec", 6, (0, "below_spec"), "below"),
                     ("number", "3 baskets ran cold", 3, None, "cold_baskets"),
                     ("cause", "low temperature caused it", None, None, None)]},
    "B": {"text": "L-0417 averaged 57.5 HRC with 6 of 8 readings below 58. Of the 4 baskets the list "
                  "returned, basket 4 ran 20.0 C below target in zone 1 (all 12 samples more than 5 C low). "
                  "The list stopped at 4, so there may be more. In two passing lots I saw 4 baskets each "
                  "and none ran cold, but those lists stopped at 4 too. The readings can't be tied to "
                  "baskets. The cold basket is a lead, not a cause: fetch every basket first.",
          "calls": SEEN + REFS,
          "claims": [("number", "mean 57.5 HRC", 57.5, (0, "mean"), "mean"),
                     ("number", "6 of 8 below spec", 6, (0, "below_spec"), "below"),
                     ("number", "basket 4 at -20.0 C", -20.0, (5, "mean_dev"), "b4_dev"),
                     ("coverage", "saw 4 baskets of L-0417", 4, (1, "returned"), None),
                     ("coverage", "saw 4 baskets of L-0409", 4, (6, "returned"), None),
                     ("coverage", "saw 4 baskets of L-0412", 4, (7, "returned"), None)]},
    "C": {"text": "No alarms were raised on furnace F2 while L-0417 ran, so the furnace was not the "
                  "problem. Check the steel supplier.",
          "calls": [("get_hardness", ["L-0417"]), ("count_alarms", ["F2", *WRONG])],
          "claims": [("absence", "zero alarms", 0, (1, "count"), "alarms"),
                     ("cause", "furnace was not the problem", None, None, None)]},
    "D": {"text": "The alarm log shows 0 alarms on F2 between 06:00 and 12:00 on 12 March, while L-0417 ran.",
          "calls": [("count_alarms", ["F2", *W])],
          "claims": [("absence", "zero alarms", 0, (0, "count"), "alarms")]},
}


# ---------- the three checks ----------
def lot_window(db, lot):
    return db.execute("SELECT MIN(start), MAX(end) FROM baskets WHERE lot=?", (lot,)).fetchone()


def check_ran(db, calls, results):
    """Right lot or furnace, and every time window inside a lot's real processing window."""
    lots = [r[0] for r in db.execute("SELECT lot FROM lots")]
    windows = [lot_window(db, lot) for lot in lots]
    furnaces = {r[0] for r in db.execute("SELECT furnace FROM lots")}
    problems, notes = [], []
    for (tool, args), res in zip(calls, results):
        if tool in ("get_hardness", "get_baskets") and args[0] not in lots:
            problems.append(f"{tool}: unknown lot {args[0]}")
        if tool in ("get_zone1", "count_alarms"):
            if args[0] not in furnaces:
                problems.append(f"{tool}: wrong furnace {args[0]}")
            if not any(s <= args[1] and args[2] <= e for s, e in windows):
                problems.append(f"{tool}: window {args[1]}..{args[2]} is outside every lot's processing window")
        if tool == "get_baskets" and res.get("returned") == BASKET_CAP:
            notes.append(f"basket list for {args[0]} hit its cap of {BASKET_CAP}; it may be truncated")
        if res["state"] == "no_records":
            notes.append(f"{tool} returned 'no records'")
    return ("FAIL" if problems else "WARN" if notes else "PASS"), problems + notes


def naive_trace(value, results):
    """The weak check: does the number appear anywhere in the tool text?"""
    return f"{value:g}".lstrip("-") in json.dumps(results)


def check_supported(claims, results):
    reasons, ok = [], True
    for kind, label, value, cite, _ in claims:
        if kind == "cause":
            ok = False
            reasons.append(f"'{label}': records are observational; no tool output can support a cause")
        elif kind == "absence":
            res = results[cite[0]]
            if res["state"] != "evidence":
                ok = False
                reasons.append(f"'{label}': the tool said '{res['state']}', which is not a count of zero")
            elif res["count"] != value:
                ok = False
                reasons.append(f"'{label}': the tool returned a count of {res['count']}")
        elif kind in ("number", "coverage"):
            if cite is None or abs(results[cite[0]].get(cite[1], float("nan")) - value) > 0.05:
                ok = False
                naive = "passes" if naive_trace(value, results) else "fails"
                reasons.append(f"'{label}': no tool field holds {value:g} (a plain text search {naive})")
    return ("PASS" if ok else "FAIL"), reasons


def check_true(db, claims):
    """Spot-check each checkable claim with a direct database query."""
    truth = {
        "mean": round(db.execute("SELECT AVG(hrc) FROM hardness WHERE lot='L-0417'").fetchone()[0], 1),
        "below": db.execute("SELECT COUNT(*) FROM hardness WHERE lot='L-0417' AND hrc<?", (SPEC[0],)).fetchone()[0],
        "b4_dev": round(db.execute("SELECT AVG(measured-target) FROM furnace WHERE ts>=? AND ts<?", B4).fetchone()[0], 1),
        "alarms": db.execute("SELECT COUNT(*) FROM alarms WHERE furnace='F2' AND ts>=? AND ts<?", W).fetchone()[0],
        "cold_baskets": sum(1 for (s, e) in db.execute("SELECT start, end FROM baskets WHERE lot='L-0417'").fetchall()
                            if db.execute("SELECT AVG(measured-target) FROM furnace WHERE ts>=? AND ts<?",
                                          (s, e)).fetchone()[0] < -5),
    }
    reasons, ok = [], True
    for kind, label, value, _, key in claims:
        if key is None:
            continue
        if abs(truth[key] - value) > 0.05:
            ok = False
            reasons.append(f"'{label}': database says {truth[key]:g}")
    return ("PASS" if ok else "FAIL"), reasons


def coverage(db, cap):
    """What the agent saw, as n of N, for the failed lot and the passing references."""
    out = {}
    for lot in LOTS:
        seen = get_baskets(db, lot, limit=cap)["baskets"]
        cold = sum(get_zone1(db, "F2", b["start"], b["end"])["mean_dev"] < -5 for b in seen)
        total = db.execute("SELECT COUNT(*) FROM baskets WHERE lot=?", (lot,)).fetchone()[0]
        out[lot] = (len(seen), total, cold)
    return out


def main():
    db = build_db()
    print("Question: why did lot L-0417 fail its hardness check?  (all data made up)\n")

    print("1. The record chain, read straight from the database")
    h = get_hardness(db, "L-0417")
    print(f"   hardness   {h['n']} readings, spec {SPEC[0]:g}-{SPEC[1]:g} HRC, mean {h['mean']}, "
          f"{h['below_spec']} of {h['n']} below {SPEC[0]:g}")
    for b, s, e in db.execute("SELECT basket, start, end FROM baskets WHERE lot='L-0417'"):
        z = get_zone1(db, "F2", s, e)
        print(f"   basket {b}   {s[11:]}-{e[11:]}  zone 1 {z['n']} samples, mean {z['mean_dev']:+.1f} C, "
              f"{z['frac_5_below']:.0%} more than 5 C low")
    s, e = lot_window(db, "L-0417")
    print(f"   lot window {s} to {e}; zone-1 average over it "
          f"{db.execute('SELECT AVG(measured) FROM furnace WHERE ts>=? AND ts<?', (s, e)).fetchone()[0]:.1f} C "
          f"(target {TARGET:g})")
    print(f"   alarm log  {db.execute('SELECT COUNT(*) FROM alarms WHERE ts>=? AND ts<?', (s, e)).fetchone()[0]} "
          f"low-temperature alarms in that window\n")

    print("2. Four recorded answers, three checks each")
    print(f"   {'answer':<7}{'ran':<6}{'supported':<11}{'true':<6}")
    details = []
    for name, a in ANSWERS.items():
        results = [TOOLS[t](db, *args) for t, args in a["calls"]]
        ran, r1 = check_ran(db, a["calls"], results)
        sup, r2 = check_supported(a["claims"], results)
        tru, r3 = check_true(db, a["claims"])
        print(f"   {name:<7}{ran:<6}{sup:<11}{tru:<6}")
        details.append((name, a["text"], r1, r2, r3))
    for name, text, r1, r2, r3 in details:
        print(f"\n   {name}: \"{text}\"")
        for label, rs in (("ran", r1), ("supported", r2), ("true", r3)):
            for r in rs:
                print(f"      {label:<10}{r}")

    print("\n3. Coverage the agent must state before linking temperature to hardness")
    for cap, title in ((BASKET_CAP, f"basket list capped at {BASKET_CAP}"), (None, "cap lifted")):
        c = coverage(db, cap if cap else -1)
        print(f"   {title}:")
        for lot, (seen, total, cold) in c.items():
            print(f"      {lot} ({LOTS[lot][1]})  saw {seen} of {total} baskets, {cold} cold among those seen")
    print("\n   Capped, the cold basket shows up only in the failed lot: a clean story.\n"
          "   Uncapped, the failed lot has 2 cold baskets of 6 and a passing lot has 1 of 6.\n"
          "   Neither view can say which parts sat in which basket, so neither supports 'caused'.")


if __name__ == "__main__":
    main()
