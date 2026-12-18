"""Compare synthetic waits with a local JSON array of observed wait durations in seconds."""

import argparse
import json
import math
from pathlib import Path

import numpy as np

from simulate import HORIZON
from wait_sensitivity import (
    DAILY_RATE_RANGE, SEEDS, TRIALS_PER_SEED, compare_study_budgets, make_batch, make_banded_waits,
)


def expand_sample(observations, rng):
    extra = rng.choice(observations, size=len(observations), replace=True)
    return np.concatenate((observations, extra))


def replay_durations(waits, draws, sample):
    indices = (draws * len(sample)).astype(int)
    return [(start, sample[index]) for (start, _), index in zip(waits, indices)]


def compare_observed_waits(seconds, seeds=SEEDS, trials_per_seed=TRIALS_PER_SEED):
    observations = np.asarray(seconds, dtype=float)
    if observations.ndim != 1 or not observations.size or not np.all(np.isfinite(observations) & (observations > 0)):
        raise ValueError('Expected a nonempty JSON array of positive, finite durations in seconds')
    minutes = np.sort(observations / 60)
    # Use the same pooled forecast for both sample sizes. No per-wait forecast was recorded.
    expected_mean = float(minutes.mean())
    forecast = expected_mean * math.log(2)

    original = {}
    doubled = {}
    tasks_per_seed = 0
    for seed in seeds:
        wait_rng = np.random.default_rng([seed, 3])
        replay_rng = np.random.default_rng([seed, 4])
        expanded = np.sort(expand_sample(minutes, np.random.default_rng([seed, 5])))
        original[seed] = []
        doubled[seed] = []
        batch = make_batch(seed, trials_per_seed, max(DAILY_RATE_RANGE))
        tasks_per_seed = sum(len(tasks) for tasks, _ in batch)
        for tasks, _ in batch:
            waits, _ = make_banded_waits(wait_rng)
            draws = replay_rng.random(len(waits))
            original[seed].append((tasks, replay_durations(waits, draws, minutes), None))
            doubled[seed].append((tasks, replay_durations(waits, draws, expanded), None))

    conditions = compare_study_budgets(original, seeds, forecast, sample_size=len(minutes))
    conditions.extend(compare_study_budgets(doubled, seeds, forecast, sample_size=2 * len(minutes)))
    return dict(seeds=list(seeds), trials_per_seed=trials_per_seed, tasks_per_seed=tasks_per_seed, horizon_days=HORIZON,
                forecast_mean_min=expected_mean, conditions=conditions)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', type=Path, help='JSON file with durations in seconds')
    args = parser.parse_args()
    data = json.loads(args.input.read_text(encoding='utf-8'))
    print(json.dumps(compare_observed_waits(data), indent=1))
