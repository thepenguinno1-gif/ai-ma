"""Simulations behind the interim-presentation charts.  Run:  python3 simulate.py  ->  results.json
A) Monte Carlo of hours a student loses per year when attention drifts during AI waits.
B) Expected progress p*S(p) for three wait-length medians (closed form, same S(p) as steps/plan.mjs).
C) Selection policies compared on simulated waits, using the scoring rule of steps/plan.mjs (rankSteps).
All inputs are assumptions written here in the open; change them and rerun."""
import json, math
import numpy as np
rng = np.random.default_rng(20261130)

# ---------- A) loss per student-year ----------
N, DAYS = 10_000, 200
lam = rng.uniform(10, 30, N)                 # AI queries per study day (assumption; replace with survey)
drift = rng.beta(5, 15, N)                   # share of waits where attention drifts, mean 0.25 (assumption)
n_drift = rng.poisson(lam * drift * DAYS)    # drifts in a year
MED, SIG = 4.0, 0.9                          # minutes to refocus: lognormal, median 4, mean ~6 (assumption)
hours = np.array([np.minimum(rng.lognormal(math.log(MED), SIG, k), 60).sum() / 60 for k in n_drift])
edges = list(range(0, 301, 20))
hist = np.histogram(np.clip(hours, 0, 299.9), bins=edges)[0]
A = dict(n=N, days=DAYS, median=float(np.median(hours)), p10=float(np.percentile(hours, 10)), p90=float(np.percentile(hours, 90)),
         mean=float(hours.mean()), bins=[f"{a}" for a in edges[:-1]], share=[round(float(h) / N * 100, 2) for h in hist])

# ---------- B) expected progress ----------
ps = [0.5 * k for k in range(1, 21)]
B = dict(p=ps, curves={str(m): [round(p * 0.5 ** (p / m), 3) for p in ps] for m in (0.75, 2.0, 3.75)},
         best={str(m): round(m / math.log(2), 2) for m in (0.75, 2.0, 3.75)})

# ---------- C) policies ----------
# Waits are scarce: only the waits in which the student actually starts a step count (4 a day, assumption).
# A step that does not fit inside the wait is cut off by the answer and stays undone.
MEDIAN_WAIT, WAITS_PER_DAY, HORIZON, TRIALS = 3.75, 4, 14, 3000
SWITCH, MIN_SLACK = 0.85, 120.0
S = lambda p: 0.5 ** (p / MEDIAN_WAIT)
def make_tasks():
    ts = []
    for j in range(8):
        steps = [float(rng.choice([2, 3, 4, 5, 6, 8])) for _ in range(rng.integers(4, 9))]
        ts.append(dict(due=float(rng.uniform(2, 14)) * 1440, steps=steps, block=float(rng.uniform(30, 90)), done_at=None))
    return ts
def pick(policy, cands, now, last):
    if policy in ('Random', 'Not split'): return cands[rng.integers(len(cands))]
    if policy == 'Shortest step first': return min(cands, key=lambda c: c[1])
    if policy == 'Earliest deadline first': return min(cands, key=lambda c: c[0]['due'])
    def score(c):
        t, p = c
        slack = (t['due'] - now) - (sum(t['steps']) + t['block'])
        return (1.0 / max(slack, MIN_SLACK)) * p * S(p) * (1.0 if last is None or last is t else SWITCH)
    return max(cands, key=score)
def run(policy):
    inside = late = total = 0.0; overrun = 0.0
    for _ in range(TRIALS):
        tasks, last = make_tasks(), None
        if policy == 'Not split':               # baseline: the assignment is one undivided piece of work
            for t in tasks: t['steps'] = [sum(t['steps'])]
        for day in range(HORIZON):
            for now in np.sort(rng.uniform(day * 1440 + 540, day * 1440 + 1320, rng.poisson(WAITS_PER_DAY))):
                cands = [(t, t['steps'][0]) for t in tasks if t['steps'] and t['due'] > now]
                if not cands: continue
                t, p = pick(policy, cands, now, last)
                wait = rng.exponential(MEDIAN_WAIT / math.log(2))
                last = t
                if wait >= p:
                    inside += p; t['steps'].pop(0)
                    if not t['steps']: t['done_at'] = now
                else: overrun += wait                 # minutes spent on a step that was cut off
        total += len(tasks); late += sum(1 for t in tasks if t['steps'])
    return dict(inside_per_day=inside / TRIALS / HORIZON, cut_off_per_day=overrun / TRIALS / HORIZON, on_time_pct=100 * (1 - late / total))
C = dict(median_wait=MEDIAN_WAIT, waits_per_day=WAITS_PER_DAY, days=HORIZON, trials=TRIALS,
         policies={p: run(p) for p in ('Not split', 'Random', 'Shortest step first', 'Earliest deadline first', 'AI-ma')})
import os
json.dump(dict(loss=A, progress=B, policies=C), open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'results.json'), 'w'), indent=1)
print(json.dumps(dict(loss={k: A[k] for k in ('median', 'p10', 'p90', 'mean')}, best=B['best'], policies=C['policies']), indent=1))
