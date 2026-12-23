"""Local supervised delay baseline. No external requests, identity data or database credentials."""

import math
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field

# One recorded booking feature: hours from creation to scheduled delivery.
# Target: delivered after the recorded deadline. No actual-delivery feature is used.
HOUR = 3_600_000
MAX_HOURS = 365 * 24
MIN_ROWS = 40
MIN_TRAIN = 30
MIN_TEST = 10
Epoch = Annotated[int, Field(gt=0, le=4_102_444_800_000)]


class HistoricalDelivery(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    created: Epoch
    scheduled: Epoch
    delivered: Epoch


class DelayRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    history: list[HistoricalDelivery] = Field(max_length=2000)
    created: Epoch
    scheduled: Epoch
    captured: Epoch


def sigmoid(x):
    return 1 / (1 + math.exp(-max(-40, min(40, x))))


def lead(created, scheduled):
    hours = (scheduled - created) / HOUR
    return hours if 0 < hours <= MAX_HOURS else None


def fit_delay(data: DelayRequest):
    rows = []
    for row in data.history:
        h = lead(row.created, row.scheduled)
        if h is not None and row.created <= row.delivered <= data.captured:
            rows.append((row.created, row.delivered, h, int(row.delivered > row.scheduled)))
    rows.sort(key=lambda r: r[0])
    count = len(rows)

    def unavailable(reason, **extra):
        return {"method": "INSUFFICIENT_DATA", "reason": reason, "samples": count, **extra}

    target = lead(data.created, data.scheduled)
    if target is None:
        return unavailable("INVALID_LEAD_TIME")
    if count < MIN_ROWS:
        return unavailable("TOO_FEW_DELIVERIES")
    # Entire groups sharing a creation time stay on one side of the split.
    boundary = rows[-max(MIN_TEST, math.ceil(count * .2))][0]
    train = [r for r in rows if r[0] < boundary and r[1] < boundary]
    test = [r for r in rows if r[0] >= boundary]
    metrics = {"trainSamples": len(train), "testSamples": len(test)}
    if len(train) < MIN_TRAIN or len(test) < MIN_TEST:
        return unavailable("TOO_FEW_TIME_SEPARATED_DELIVERIES", **metrics)
    y = [r[3] for r in train]
    if min(sum(y), len(y) - sum(y)) < 5 or min(
        sum(r[3] for r in test), sum(1 - r[3] for r in test)
    ) < 2:
        return unavailable("TOO_FEW_BOTH_OUTCOMES", **metrics)
    feature = [math.log1p(r[2]) for r in train]
    mean = sum(feature) / len(feature)
    std = math.sqrt(sum((x - mean) ** 2 for x in feature) / len(feature))
    if std < 1e-6:
        return unavailable("NO_LEAD_TIME_VARIATION", **metrics)
    x = [(v - mean) / std for v in feature]
    base = sum(y) / len(y)
    intercept, slope = math.log(base / (1 - base)), 0.0
    # Regularized logistic regression via deterministic full-batch gradient descent.
    for _ in range(450):
        errors = [sigmoid(intercept + slope * v) - label for v, label in zip(x, y)]
        intercept -= .15 * sum(errors) / len(x)
        slope -= .15 * (sum(e * v for e, v in zip(errors, x)) / len(x) + .02 * slope)

    def predict(hours):
        return sigmoid(intercept + slope * (math.log1p(hours) - mean) / std)

    brier = sum((predict(r[2]) - r[3]) ** 2 for r in test) / len(test)
    baseline = sum((base - r[3]) ** 2 for r in test) / len(test)
    metrics.update({"brier": round(brier, 4), "baselineBrier": round(baseline, 4)})
    if brier >= baseline - .005:
        return unavailable("BASELINE_NOT_IMPROVED", **metrics)
    if not min(r[2] for r in train) <= target <= max(r[2] for r in train):
        return unavailable("OUTSIDE_TRAINING_RANGE", **metrics)
    return {
        "method": "ML_LOGISTIC",
        "samples": count,
        **metrics,
        "lateScore": round(predict(target), 4),
        "modelVersion": "lead-time-logistic-v1"
    }


def create_prediction_router(require_bridge):
    router = APIRouter()

    @router.get("/v1/predictions/health", dependencies=[Depends(require_bridge)])
    def health():
        return {"status": "ok", "modelVersion": "lead-time-logistic-v1"}

    @router.post("/v1/predictions/delay", dependencies=[Depends(require_bridge)])
    def delay(body: DelayRequest):
        return fit_delay(body)

    return router
