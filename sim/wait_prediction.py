"""Evaluate wait predictions in submission order using only completed history."""

import argparse
import heapq
import json
import math
from collections import defaultdict, deque
from pathlib import Path

PRIOR_MEDIAN_SECONDS = 225
PRIOR_WEIGHT = 20
HISTORY_LIMIT = 300
THRESHOLDS_SECONDS = (60, 180, 300)


class WaitHistory:
    def __init__(self):
        self.recent = deque(maxlen=HISTORY_LIMIT)

    def record(self, kind, duration_seconds):
        self.recent.append((kind, duration_seconds))

    def survival(self, seconds, kind=None):
        prior = 0.5 ** (seconds / PRIOR_MEDIAN_SECONDS)
        pooled_hits = sum(duration >= seconds for _, duration in self.recent)
        pooled = (pooled_hits + PRIOR_WEIGHT * prior) / (len(self.recent) + PRIOR_WEIGHT)
        if kind is None:
            return pooled
        # Each completed wait contributes once. Use other kinds to supplement a small group.
        same = [duration for label, duration in self.recent if label == kind]
        other = [duration for label, duration in self.recent if label != kind]
        if not same or not other:
            return pooled
        other_hits = sum(duration >= seconds for duration in other)
        other_probability = (other_hits + PRIOR_WEIGHT * prior) / (len(other) + PRIOR_WEIGHT)
        return (sum(duration >= seconds for duration in same) + PRIOR_WEIGHT * other_probability) / (len(same) + PRIOR_WEIGHT)

    def remaining_probability(self, work_seconds, elapsed_seconds=0, kind=None):
        if any(not math.isfinite(value) or value < 0 for value in (work_seconds, elapsed_seconds)):
            raise ValueError('Expected nonnegative finite work and elapsed seconds')
        if work_seconds == 0:
            return 1.0
        still_waiting = self.survival(elapsed_seconds, kind)
        return self.survival(elapsed_seconds + work_seconds, kind) / still_waiting if still_waiting else 0.0


def evaluate(records):
    history = WaitHistory()
    errors = defaultdict(float)
    pending = []
    previous_start = -math.inf
    for index, record in enumerate(records):
        kind = record['kind']
        duration = record['duration_seconds']
        start = record['started_at_seconds']
        if not isinstance(kind, str) or not kind.strip():
            raise ValueError('Expected a nonempty request kind')
        if (isinstance(duration, bool) or not isinstance(duration, (int, float))
                or not math.isfinite(duration) or duration <= 0):
            raise ValueError('Expected a positive finite duration in seconds')
        if (isinstance(start, bool) or not isinstance(start, (int, float))
                or not math.isfinite(start) or start < previous_start):
            raise ValueError('Expected finite start times in chronological order')
        previous_start = start
        while pending and pending[0][0] <= start:
            _, _, completed_kind, completed_duration = heapq.heappop(pending)
            history.record(completed_kind, completed_duration)
        predictions = [(threshold, history.remaining_probability(threshold),
                        history.remaining_probability(threshold, kind=kind)) for threshold in THRESHOLDS_SECONDS]
        heapq.heappush(pending, (start + duration, index, kind, duration))
        for threshold, pooled, grouped in predictions:
            actual = duration >= threshold
            errors[threshold, 'pooled'] += (pooled - actual) ** 2
            errors[threshold, 'grouped'] += (grouped - actual) ** 2
    return {
        'records': len(records),
        'thresholds': [
            {'seconds': threshold, 'brier': {
                method: errors[threshold, method] / len(records) if records else None
                for method in ('pooled', 'grouped')
            }}
            for threshold in THRESHOLDS_SECONDS
        ],
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', type=Path, help='JSON array with started_at_seconds, kind and duration_seconds')
    args = parser.parse_args()
    records = json.loads(args.input.read_text(encoding='utf-8'))
    if not isinstance(records, list):
        parser.error('Expected a JSON array of wait records')
    print(json.dumps(evaluate(records), indent=2))
