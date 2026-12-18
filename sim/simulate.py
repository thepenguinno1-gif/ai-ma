"""Simulations behind the interim-presentation charts.  Run:  python3 simulate.py  ->  results.json
A) Monte Carlo of hours a student loses per year when attention drifts during AI waits.
B) Expected progress p*S(p) for three wait-length medians.
C) Selection policies compared on shared simulated tasks and waits.
D) Deadline completion with regular study, with or without using AI waits.
All inputs are assumptions written here in the open; change them and rerun."""
import json
import math
from pathlib import Path

import numpy as np

SEED = 20261130

# ---------- A) loss per student-year ----------
def loss_per_year():
    rng = np.random.default_rng(SEED)
    n, days = 10_000, 200
    lam = rng.uniform(10, 30, n)              # AI queries per study day (assumption; replace with survey)
    drift = rng.beta(5, 15, n)                # share of waits where attention drifts, mean 0.25 (assumption)
    n_drift = rng.poisson(lam * drift * days)
    median, sigma = 4.0, 0.9                 # minutes to refocus: lognormal, median 4, mean ~6 (assumption)
    hours = np.array([np.minimum(rng.lognormal(math.log(median), sigma, k), 60).sum() / 60 for k in n_drift])
    edges = list(range(0, 301, 20))
    hist = np.histogram(np.clip(hours, 0, 299.9), bins=edges)[0]
    return dict(n=n, days=days, median=float(np.median(hours)), p10=float(np.percentile(hours, 10)), p90=float(np.percentile(hours, 90)),
                mean=float(hours.mean()), bins=[f"{a}" for a in edges[:-1]], share=[round(float(h) / n * 100, 2) for h in hist])

# ---------- B) expected progress ----------
def expected_progress():
    lengths = [0.5 * k for k in range(1, 21)]
    medians = (0.75, 2.0, 3.75)
    return dict(p=lengths, curves={str(m): [round(p * 0.5 ** (p / m), 3) for p in lengths] for m in medians},
                best={str(m): round(m / math.log(2), 2) for m in medians})

# ---------- C) policies ----------
# Waits are scarce: only the waits in which the student actually starts a step count (4 a day, assumption).
MEDIAN_WAIT, WAITS_PER_DAY, HORIZON, TRIALS = 3.75, 4, 14, 3000
SWITCH, MIN_SLACK = 0.85, 120.0
POLICIES = ('Not split', 'Random', 'Shortest step first', 'Earliest deadline first', 'AI-ma')
STUDY_START = 22 * 60
STUDY_BUDGETS = ((60, 120), (30, 60))
FINISH_POLICY = 'AI-ma + finish bonus'
FINISH_BONUS = 2.0
HYBRID_POLICY = 'AI-ma for short waits, deadline for long waits'
LONG_WAIT_MEAN_THRESHOLD = 5.0
STUDY_POLICIES = ('No AI waits', 'Random', 'Shortest step first', 'Earliest deadline first', 'AI-ma', FINISH_POLICY)


def make_tasks(rng):
    tasks = []
    for _ in range(8):
        steps = tuple(float(rng.choice([2, 3, 4, 5, 6, 8])) for _ in range(rng.integers(4, 9)))
        tasks.append(dict(due=float(rng.uniform(2, 14)) * 1440, steps=steps, block=float(rng.uniform(30, 90))))
    return tasks


def make_trial(rng):
    tasks = make_tasks(rng)
    waits = []
    for day in range(HORIZON):
        count = rng.poisson(WAITS_PER_DAY)
        starts = np.sort(rng.uniform(day * 1440 + 540, day * 1440 + STUDY_START, count))
        durations = rng.exponential(MEDIAN_WAIT / math.log(2), count)
        waits.extend(zip(starts, durations))
    return tasks, waits


def pick(policy, cands, now, last, choice_rng, next_study=None, wait_median=MEDIAN_WAIT):
    if policy == HYBRID_POLICY:
        policy = 'AI-ma' if wait_median < LONG_WAIT_MEAN_THRESHOLD * math.log(2) else 'Earliest deadline first'
    if policy in ('Random', 'Not split'):
        return cands[choice_rng.integers(len(cands))]
    if policy == 'Shortest step first':
        return min(cands, key=lambda c: c[1])
    if policy == 'Earliest deadline first':
        return min(cands, key=lambda c: c[0]['due'])

    def score(c):
        t, p = c
        slack = (t['due'] - now) - (sum(t['steps']) + t['block'])
        prob = 0.5 ** (p / wait_median)
        current_score = (1.0 / max(slack, MIN_SLACK)) * p * prob * (1.0 if last is None or last is t else SWITCH)
        if policy == FINISH_POLICY and next_study is not None and len(t['steps']) == 1:
            study_start, study_duration = next_study
            study_end = min(study_start + study_duration, t['due'])
            if now + p <= study_start and t['block'] <= study_end - study_start:
                return current_score * FINISH_BONUS
        return current_score

    return max(cands, key=score)


def study_schedule(weekday_minutes, weekend_minutes):
    return [
        (day * 1440 + STUDY_START, weekday_minutes if day % 7 < 5 else weekend_minutes)
        for day in range(HORIZON)
    ]


def study_timeline(waits, study_periods):
    periods = [(now, duration, False) for now, duration in waits]
    periods.extend((now, duration, True) for now, duration in study_periods)
    periods.sort()
    for index, (now, duration, is_study) in enumerate(periods):
        # Time that overlaps a later window cannot be spent twice.
        if index + 1 < len(periods):
            duration = min(duration, periods[index + 1][0] - now)
        if duration > 0:
            yield now, duration, is_study


def spend_study_time(tasks, now, duration):
    end = now + duration
    for task in sorted(tasks, key=lambda t: t['due']):
        remaining = min(end, task['due']) - now
        if remaining <= 0:
            continue
        while task['steps'] and task['steps'][0] <= remaining:
            minutes = task['steps'].pop(0)
            now += minutes
            remaining -= minutes
        if task['steps']:
            task['steps'][0] -= remaining
            now += remaining
        else:
            minutes = min(task['block'], remaining)
            task['block'] -= minutes
            now += minutes


def run_trial(policy, initial_tasks, waits, choice_rng, study_periods=None, wait_median=MEDIAN_WAIT, wait_forecasts=None):
    # Only this policy's copy is changed by completing steps.
    tasks = [dict(t, steps=list(t['steps'])) for t in initial_tasks]
    if policy == 'Not split':
        for task in tasks:
            task['steps'] = [sum(task['steps'])]

    inside = cut_off = 0.0
    last = None
    if study_periods is None:
        periods = ((now, wait, False) for now, wait in waits)
    else:
        periods = study_timeline(() if policy == 'No AI waits' else waits, study_periods)
    for now, duration, is_study in periods:
        if is_study:
            spend_study_time(tasks, now, duration)
            continue
        cands = [(t, t['steps'][0]) for t in tasks if t['steps'] and t['due'] > now]
        if not cands:
            continue
        next_study = None
        if policy == FINISH_POLICY and study_periods is not None:
            next_study = next((period for period in study_periods if period[0] > now), None)
        forecast = wait_median if wait_forecasts is None else wait_forecasts[now]
        task, minutes = pick(policy, cands, now, last, choice_rng, next_study, forecast)
        last = task
        available = min(duration, task['due'] - now)
        if minutes <= available:
            inside += minutes
            task['steps'].pop(0)
        else:
            cut_off += available
    finished = sum(not t['steps'] and (study_periods is None or t['block'] == 0) for t in tasks)
    return inside, cut_off, finished


def run(policy, trials, study_periods=None):
    # Policy choices never consume the random numbers that generate tasks or waits.
    choice_rng = np.random.default_rng(SEED + 1)
    inside = cut_off = 0.0
    on_time = total = 0
    for tasks, waits in trials:
        progress, interrupted, finished = run_trial(policy, tasks, waits, choice_rng, study_periods)
        inside += progress
        cut_off += interrupted
        on_time += finished
        total += len(tasks)
    days = len(trials) * HORIZON
    return dict(inside_per_day=inside / days, cut_off_per_day=cut_off / days, on_time_pct=100 * on_time / total)


def compare_policies(trials):
    return dict(median_wait=MEDIAN_WAIT, waits_per_day=WAITS_PER_DAY, days=HORIZON, trials=len(trials),
                policies={policy: run(policy, trials) for policy in POLICIES})


def compare_with_study(trials):
    conditions = []
    for weekday, weekend in STUDY_BUDGETS:
        study_periods = study_schedule(weekday, weekend)
        results = {policy: run(policy, trials, study_periods) for policy in STUDY_POLICIES}
        baseline = results['No AI waits']['on_time_pct']
        for row in results.values():
            row['on_time_delta_pp'] = row['on_time_pct'] - baseline
        conditions.append(dict(weekday_min=weekday, weekend_min=weekend, policies=results))
    return dict(starts_at_minute=STUDY_START, finish_bonus_multiplier=FINISH_BONUS, conditions=conditions)


if __name__ == '__main__':
    loss = loss_per_year()
    progress = expected_progress()
    scenario_rng = np.random.default_rng(SEED)
    trials = [make_trial(scenario_rng) for _ in range(TRIALS)]
    comparison = compare_policies(trials)
    with_study = compare_with_study(trials)
    results = dict(loss=loss, progress=progress, policies=comparison, study=with_study)
    with Path(__file__).with_name('results.json').open('w', encoding='utf-8', newline='\n') as output:
        json.dump(results, output, indent=1)
    print(json.dumps(dict(loss={k: loss[k] for k in ('median', 'p10', 'p90', 'mean')},
                          best=progress['best'], policies=comparison['policies'], study=with_study), indent=1))
