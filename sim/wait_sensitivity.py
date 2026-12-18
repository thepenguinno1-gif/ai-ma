"""Compare study policies across AI wait assumptions using the same random draws."""
import argparse
import json
import math

import numpy as np

from simulate import (
    FINISH_POLICY, HORIZON, HYBRID_POLICY, LONG_WAIT_MEAN_THRESHOLD, SEED, STUDY_BUDGETS, STUDY_START,
    make_tasks, run_trial, study_schedule,
)

MEDIANS = (1, 2, 3.75)
WAITS_PER_DAY = (6, 8, 10)
SEEDS = tuple(range(SEED, SEED + 8))
TRIALS_PER_SEED = 375
POLICIES = ('AI-ma', 'Earliest deadline first', FINISH_POLICY, HYBRID_POLICY)
MEAN_WAIT_RANGE = (1, 10)
DAILY_RATE_RANGE = (6, 10)
WAIT_BANDS = (
    ('short', (1, 3), (6, 10)),
    ('long', (3, 10), (3, 5)),
)


def make_wait_pool(rng, max_rate):
    waits = []
    for day in range(HORIZON):
        count = rng.poisson(max_rate)
        starts = np.sort(rng.uniform(day * 1440 + 540, day * 1440 + STUDY_START, count))
        durations = rng.exponential(1 / math.log(2), count)
        keep_draws = rng.random(count)
        waits.extend(zip(starts, durations, keep_draws))
    return waits


def select_waits(pool, median, keep_probability):
    # Thinning the same Poisson arrivals keeps the smaller-rate waits in the larger-rate sample.
    return [(start, duration * median) for start, duration, draw in pool if draw < keep_probability]


def select_waits_with_forecasts(pool, daily_rates, max_rate, rng):
    waits = []
    forecasts = {}
    predicted_means = rng.uniform(*MEAN_WAIT_RANGE, len(pool))
    for (start, unit_duration, keep_draw), predicted_mean in zip(pool, predicted_means):
        if keep_draw >= daily_rates[int(start // 1440)] / max_rate:
            continue
        # Each duration was sampled separately from an exponential with median one.
        predicted_median = predicted_mean * math.log(2)
        waits.append((start, unit_duration * predicted_median))
        forecasts[start] = predicted_median
    return waits, forecasts


def make_banded_waits(rng):
    waits = []
    forecasts = {}
    for day in range(HORIZON):
        for _, duration_range, count_range in WAIT_BANDS:
            count = rng.integers(count_range[0], count_range[1] + 1)
            starts = rng.uniform(day * 1440 + 540, day * 1440 + STUDY_START, count)
            durations = rng.uniform(*duration_range, count)
            waits.extend(zip(starts, durations))
            # The policy sees the band's expected mean in the existing score's median units.
            forecast = (sum(duration_range) / 2) * math.log(2)
            forecasts.update(dict.fromkeys(starts, forecast))
    return sorted(waits), forecasts


def make_batch(seed, trials_per_seed, max_rate):
    rng = np.random.default_rng(seed)
    return [(make_tasks(rng), make_wait_pool(rng, max_rate)) for _ in range(trials_per_seed)]


def measure(policy, trials, seed, study_periods, median):
    choice_rng = np.random.default_rng(seed)
    finished = 0
    minutes = 0.0
    for tasks, waits, forecasts in trials:
        progress, _, on_time = run_trial(policy, tasks, waits, choice_rng, study_periods,
                                         wait_median=median, wait_forecasts=forecasts)
        finished += on_time
        minutes += progress
    return finished, minutes


def compare_study_budgets(trials, seeds, median, **wait_condition):
    conditions = []
    for weekday, weekend in STUDY_BUDGETS:
        study_periods = study_schedule(weekday, weekend)
        results = {
            policy: [measure(policy, trials[seed], seed, study_periods, median) for seed in seeds]
            for policy in POLICIES
        }
        conditions.append(dict(wait_condition, weekday_min=weekday, weekend_min=weekend,
                               finished_by_seed={p: [finished for finished, _ in rows] for p, rows in results.items()},
                               inside_min_by_seed={p: [minutes for _, minutes in rows] for p, rows in results.items()}))
    return conditions


def compare_wait_conditions(seeds=SEEDS, trials_per_seed=TRIALS_PER_SEED, random_conditions=False, banded_conditions=False):
    max_rate = max(DAILY_RATE_RANGE)
    batches = {seed: make_batch(seed, trials_per_seed, max_rate) for seed in seeds}
    if banded_conditions:
        trials = {}
        for seed, batch in batches.items():
            wait_rng = np.random.default_rng([seed, 3])
            trials[seed] = [(tasks, *make_banded_waits(wait_rng)) for tasks, _ in batch]
        conditions = compare_study_budgets(trials, seeds, None, forecast_case='banded',
                                           wait_bands=[dict(name=name, duration_min=duration, count_per_day=count)
                                                       for name, duration, count in WAIT_BANDS])
    elif random_conditions:
        trials = {}
        for seed, batch in batches.items():
            forecast_rng = np.random.default_rng([seed, 1])
            daily_rate_rng = np.random.default_rng([seed, 2])
            low_rate, high_rate = DAILY_RATE_RANGE
            trials[seed] = [
                (tasks, *select_waits_with_forecasts(pool, daily_rate_rng.integers(low_rate, high_rate + 1, HORIZON),
                                                    max_rate, forecast_rng))
                for tasks, pool in batch
            ]
        conditions = compare_study_budgets(trials, seeds, None, forecast_case='random_daily_rate_and_mean')
    else:
        conditions = []
        for median in MEDIANS:
            for rate in WAITS_PER_DAY:
                trials = {
                    seed: [(tasks, select_waits(pool, median, rate / max_rate), None) for tasks, pool in batch]
                    for seed, batch in batches.items()
                }
                conditions.extend(compare_study_budgets(trials, seeds, median, forecast_case='fixed',
                                                       median_wait_min=median, mean_waits_per_day=rate))
    tasks_per_seed = sum(len(tasks) for tasks, _ in batches[seeds[0]])
    result = dict(seeds=list(seeds), trials_per_seed=trials_per_seed, tasks_per_seed=tasks_per_seed,
                  horizon_days=HORIZON, switch_threshold_mean_min=LONG_WAIT_MEAN_THRESHOLD, conditions=conditions)
    if not banded_conditions:
        result.update(mean_wait_range_min=list(MEAN_WAIT_RANGE), daily_rate_range=list(DAILY_RATE_RANGE))
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    scenarios = parser.add_mutually_exclusive_group()
    scenarios.add_argument('--random', action='store_true', help='draw both daily wait rates and per-wait forecasts')
    scenarios.add_argument('--bands', action='store_true', help='draw both short and long waits each day')
    args = parser.parse_args()
    print(json.dumps(compare_wait_conditions(random_conditions=args.random, banded_conditions=args.bands), indent=1))
