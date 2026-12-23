import unittest

from fleetmind_predictions import DelayRequest, HistoricalDelivery, fit_delay, HOUR


def dataset(n=100, constant=False, single=False):
    base = 1_700_000_000_000
    history = []
    for i in range(n):
        created = base + i * 10 * 24 * HOUR
        short = i % 2 == 0
        lead = 24 if constant else (3 if short else 72)
        scheduled = created + lead * HOUR
        delivered = scheduled + HOUR if single or short else scheduled - HOUR
        history.append(
            HistoricalDelivery(created=created, scheduled=scheduled, delivered=delivered)
        )
    captured = base + n * 10 * 24 * HOUR
    return DelayRequest(
        history=history, created=captured - 2 * HOUR,
        scheduled=captured + HOUR,
        captured=captured
    )


class TestDelay(unittest.TestCase):
    def test_empty(self):
        d = dataset(0)
        self.assertEqual(fit_delay(d)["reason"], "TOO_FEW_DELIVERIES")

    def test_trains_and_validates(self):
        result = fit_delay(dataset())
        self.assertEqual(result["method"], "ML_LOGISTIC")
        self.assertGreater(result["lateScore"], .5)
        self.assertLess(result["brier"], result["baselineBrier"])
        self.assertEqual(result["testSamples"], 20)

    def test_no_both_classes(self):
        self.assertEqual(fit_delay(dataset(single=True))["reason"], "TOO_FEW_BOTH_OUTCOMES")

    def test_no_variation(self):
        self.assertEqual(fit_delay(dataset(constant=True))["reason"], "NO_LEAD_TIME_VARIATION")

    def test_outside_training(self):
        d = dataset()
        d.scheduled = d.created + 500 * HOUR
        self.assertEqual(fit_delay(d)["reason"], "OUTSIDE_TRAINING_RANGE")

    def test_chronological_purge(self):
        d = dataset()
        boundary = d.history[80].created
        for r in d.history[: 80]:
            r.delivered = boundary + HOUR
        self.assertEqual(fit_delay(d)["reason"], "TOO_FEW_TIME_SEPARATED_DELIVERIES")

    def test_baseline_not_improved(self):
        d = dataset()
        for r in d.history[80: ]:
            r.delivered = r.scheduled - HOUR if r.delivered > r.scheduled else r.scheduled + HOUR
        self.assertEqual(fit_delay(d)["reason"], "BASELINE_NOT_IMPROVED")


if __name__ == "__main__":
    unittest.main()
