import math
import unittest

import numpy as np

from observed_waits import compare_observed_waits, expand_sample, replay_durations
from wait_prediction import PRIOR_MEDIAN_SECONDS, WaitHistory, evaluate
from simulate import FINISH_POLICY, HORIZON, HYBRID_POLICY, pick, run_trial, study_schedule, study_timeline
from wait_sensitivity import compare_wait_conditions, make_banded_waits, select_waits, select_waits_with_forecasts


class PolicySimulationTest(unittest.TestCase):
    def test_prediction_uses_request_kind_and_time_already_waited(self):
        history = WaitHistory()
        for _ in range(25):
            history.record('question', 20)
            history.record('coding', 240)
        self.assertGreater(history.remaining_probability(180, kind='coding'), history.remaining_probability(180))
        self.assertLess(history.remaining_probability(180, kind='question'), history.remaining_probability(180))
        self.assertEqual(history.remaining_probability(180, kind='unknown'), history.remaining_probability(180))
        self.assertAlmostEqual(history.remaining_probability(180, 60, 'coding'),
                               history.survival(240, 'coding') / history.survival(60, 'coding'))

    def test_prediction_cannot_use_a_response_still_in_progress(self):
        results = evaluate([
            dict(started_at_seconds=0, kind='coding', duration_seconds=400),
            dict(started_at_seconds=10, kind='coding', duration_seconds=30),
        ])
        prior = 0.5 ** (60 / PRIOR_MEDIAN_SECONDS)
        expected = ((prior - 1) ** 2 + prior ** 2) / 2
        self.assertAlmostEqual(results['thresholds'][0]['brier']['pooled'], expected)
        self.assertAlmostEqual(results['thresholds'][0]['brier']['grouped'], expected)

    def setUp(self):
        self.rng = np.random.default_rng(1)

    def test_finishing_when_reply_and_due_coincide_counts(self):
        tasks = [dict(due=8, steps=(3,), block=30)]
        self.assertEqual(run_trial('AI-ma', tasks, [(5, 3)], self.rng), (3, 0, 1))

    def test_step_finishing_after_due_does_not_count(self):
        tasks = [dict(due=10, steps=(2, 4), block=30)]
        self.assertEqual(run_trial('AI-ma', tasks, [(0, 2), (8, 10)], self.rng), (2, 2, 0))

    def test_policies_can_reuse_the_same_unchanged_trial(self):
        tasks = [dict(due=10, steps=(4,), block=30), dict(due=20, steps=(2,), block=30)]
        waits = [(0, 2), (5, 4)]
        self.assertEqual(run_trial('Earliest deadline first', tasks, waits, self.rng), (4, 2, 1))
        self.assertEqual(run_trial('Shortest step first', tasks, waits, self.rng), (6, 0, 2))
        self.assertEqual(run_trial('Earliest deadline first', tasks, waits, self.rng), (4, 2, 1))

    def test_study_can_finish_the_whole_task_without_ai_waits(self):
        tasks = [dict(due=12, steps=(3,), block=5)]
        waits = [(0, 3)]
        self.assertEqual(run_trial('No AI waits', tasks, waits, self.rng, [(4, 8)]), (0, 0, 1))

    def test_ai_wait_saves_study_time_but_cannot_replace_block_work(self):
        tasks = [dict(due=10, steps=(3,), block=5)]
        waits = [(0, 6)]
        study = [(4, 6)]
        self.assertEqual(run_trial('No AI waits', tasks, waits, self.rng, study), (0, 0, 0))
        self.assertEqual(run_trial('AI-ma', tasks, waits, self.rng, study), (3, 0, 1))
        self.assertEqual(run_trial('AI-ma', tasks, waits, self.rng, []), (3, 0, 0))

    def test_study_carries_partial_work_over_and_stops_at_deadline(self):
        tasks = [dict(due=10, steps=(3,), block=4)]
        self.assertEqual(run_trial('No AI waits', tasks, [], self.rng, [(0, 1), (4, 8)]), (0, 0, 1))
        self.assertEqual(run_trial('No AI waits', tasks, [], self.rng, [(0, 1), (5, 8)]), (0, 0, 0))

    def test_study_always_starts_with_earliest_deadline(self):
        tasks = [dict(due=10, steps=(3,), block=3), dict(due=4, steps=(2,), block=1)]
        self.assertEqual(run_trial('No AI waits', tasks, [], self.rng, [(0, 9)]), (0, 0, 2))

    def test_time_windows_do_not_overlap_and_weekends_get_more_study(self):
        self.assertEqual(list(study_timeline([(0, 8), (3, 9)], [(10, 6)])),
                         [(0, 3, False), (3, 7, False), (10, 6, True)])
        first_week = study_schedule(60, 120)[:7]
        self.assertEqual([minutes for _, minutes in first_week], [60, 60, 60, 60, 60, 120, 120])

    def test_finish_bonus_can_complete_an_extra_task_in_the_next_study_period(self):
        tasks = [dict(due=20, steps=(3, 3), block=30), dict(due=15, steps=(3,), block=5)]
        waits = [(0, 3)]
        study = [(10, 5)]
        self.assertEqual(run_trial('AI-ma', tasks, waits, self.rng, study), (3, 0, 0))
        self.assertEqual(run_trial(FINISH_POLICY, tasks, waits, self.rng, study), (3, 0, 1))

    def test_finish_bonus_respects_the_study_window_and_deadline(self):
        first = dict(due=20, steps=(3, 3), block=30)
        second = dict(due=14, steps=(3,), block=5)
        candidates = [(first, 3), (second, 3)]
        self.assertIs(pick(FINISH_POLICY, candidates, 0, None, self.rng, (10, 5))[0], first)
        second['due'] = 20
        self.assertIs(pick(FINISH_POLICY, candidates, 0, None, self.rng, (10, 4))[0], first)
        self.assertIs(pick(FINISH_POLICY, candidates, 8, None, self.rng, (10, 5))[0], first)

    def test_ai_ma_score_uses_the_experiment_median(self):
        short = dict(due=20, steps=(2,), block=30)
        long = dict(due=20, steps=(5,), block=30)
        candidates = [(short, 2), (long, 5)]
        self.assertIs(pick('AI-ma', candidates, 0, None, self.rng, wait_median=1)[0], short)
        self.assertIs(pick('AI-ma', candidates, 0, None, self.rng, wait_median=3.75)[0], long)

    def test_wait_conditions_scale_shared_durations_and_keep_a_subset_of_starts(self):
        pool = [(10, 2, 0.3), (20, 3, 0.7), (30, 1, 0.9)]
        self.assertEqual(select_waits(pool, 1, 0.6), [(10, 2)])
        self.assertEqual(select_waits(pool, 2, 0.8), [(10, 4), (20, 6)])
        self.assertEqual(select_waits(pool, 3.75, 1), [(10, 7.5), (20, 11.25), (30, 3.75)])

    def test_wait_comparison_repeats_with_the_same_seeds(self):
        first = compare_wait_conditions(seeds=(100, 101), trials_per_seed=2)
        second = compare_wait_conditions(seeds=(100, 101), trials_per_seed=2)
        self.assertEqual(first, second)
        self.assertEqual(len(first['conditions']), 18)
        random = compare_wait_conditions(seeds=(100, 101), trials_per_seed=2, random_conditions=True)
        self.assertEqual(random, compare_wait_conditions(seeds=(100, 101), trials_per_seed=2, random_conditions=True))
        self.assertEqual(len(random['conditions']), 2)

    def test_switch_uses_the_forecast_even_when_actual_wait_is_short(self):
        tasks = [dict(due=15, steps=(5,), block=30), dict(due=20, steps=(2,), block=30)]
        waits = [(0, 2)]
        self.assertEqual(run_trial(HYBRID_POLICY, tasks, waits, self.rng, study_periods=[],
                                   wait_forecasts={0: 2 * math.log(2)}), (2, 0, 0))
        self.assertEqual(run_trial(HYBRID_POLICY, tasks, waits, self.rng, study_periods=[],
                                   wait_forecasts={0: 5 * math.log(2)}), (0, 2, 0))

    def test_fewer_waits_keep_the_same_forecast_and_duration(self):
        pool = [(10, 2, 0.2), (20, 3, 0.7), (1450, 1, 0.9)]
        fewer = select_waits_with_forecasts(pool, (6, 10), 10, np.random.default_rng(42))
        more = select_waits_with_forecasts(pool, (10, 10), 10, np.random.default_rng(42))
        self.assertEqual(fewer[0], [more[0][0], more[0][2]])
        self.assertEqual(fewer[1], {start: more[1][start] for start in (10, 1450)})
        for (start, duration), (_, unit_duration, _) in zip(more[0], pool):
            median = more[1][start]
            self.assertTrue(1 <= median / math.log(2) <= 10)
            self.assertEqual(duration, unit_duration * median)

    def test_banded_waits_have_both_kinds_each_day_with_fixed_forecasts(self):
        waits, forecasts = make_banded_waits(np.random.default_rng(42))
        self.assertEqual((waits, forecasts), make_banded_waits(np.random.default_rng(42)))
        daily_counts = [[0, 0] for _ in range(HORIZON)]
        for start, duration in waits:
            counts = daily_counts[int(start // 1440)]
            if forecasts[start] == 2 * math.log(2):
                self.assertTrue(1 <= duration <= 3)
                counts[0] += 1
            else:
                self.assertEqual(forecasts[start], 6.5 * math.log(2))
                self.assertTrue(3 <= duration <= 10)
                counts[1] += 1
        for short, long in daily_counts:
            self.assertTrue(6 <= short <= 10)
            self.assertTrue(3 <= long <= 5)

    def test_observed_replay_keeps_wait_starts_and_expands_only_from_observations(self):
        original = np.array([1, 2, 4])
        expanded = expand_sample(original, self.rng)
        self.assertEqual(expanded[:3].tolist(), original.tolist())
        self.assertEqual(len(expanded), 6)
        self.assertTrue(set(expanded) <= set(original))
        waits = [(9, 0), (20, 0)]
        self.assertEqual(replay_durations(waits, np.array([0.0, 0.9]), original), [(9, 1), (20, 4)])

    def test_observed_replay_is_reproducible_and_shares_a_pooled_forecast(self):
        settings = dict(seeds=(100,), trials_per_seed=2)
        first = compare_observed_waits([20, 60, 240], **settings)
        self.assertEqual(first, compare_observed_waits([20, 60, 240], **settings))
        self.assertEqual([row['sample_size'] for row in first['conditions']], [3, 3, 6, 6])
        for row in first['conditions']:
            for metric in ('finished_by_seed', 'inside_min_by_seed'):
                self.assertEqual(row[metric][HYBRID_POLICY], row[metric]['AI-ma'])
