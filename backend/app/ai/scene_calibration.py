from __future__ import annotations

import math
from typing import Sequence

import numpy as np


def softmax(logits: Sequence[float], temperature: float) -> np.ndarray:
    if not math.isfinite(temperature) or temperature <= 0:
        raise ValueError("Temperature must be a positive finite number.")
    values = np.asarray(logits, dtype=np.float64) / temperature
    values -= np.max(values)
    probabilities = np.exp(values)
    return probabilities / probabilities.sum()


def fit_temperature(
    logits: Sequence[Sequence[float]],
    true_indices: Sequence[int],
    minimum: float = 0.05,
    maximum: float = 20.0,
) -> float:
    values = np.asarray(logits, dtype=np.float64)
    targets = np.asarray(true_indices, dtype=np.int64)
    if values.ndim != 2 or values.shape[0] != targets.size or targets.size == 0:
        raise ValueError("Logits and labels must contain the same non-empty number of samples.")
    if np.any(targets < 0) or np.any(targets >= values.shape[1]):
        raise ValueError("A true label index is outside the classifier's class range.")
    if not 0 < minimum < maximum:
        raise ValueError("Temperature bounds must satisfy 0 < minimum < maximum.")

    log_min, log_max = math.log(minimum), math.log(maximum)
    ratio = (math.sqrt(5.0) - 1.0) / 2.0
    left = log_max - ratio * (log_max - log_min)
    right = log_min + ratio * (log_max - log_min)

    def mean_nll(log_temperature: float) -> float:
        temperature = math.exp(log_temperature)
        scaled = values / temperature
        max_logits = np.max(scaled, axis=1, keepdims=True)
        log_partition = max_logits[:, 0] + np.log(
            np.exp(scaled - max_logits).sum(axis=1)
        )
        return float(np.mean(log_partition - scaled[np.arange(targets.size), targets]))

    left_loss, right_loss = mean_nll(left), mean_nll(right)
    for _ in range(100):
        if left_loss <= right_loss:
            log_max, right, right_loss = right, left, left_loss
            left = log_max - ratio * (log_max - log_min)
            left_loss = mean_nll(left)
        else:
            log_min, left, left_loss = left, right, right_loss
            right = log_min + ratio * (log_max - log_min)
            right_loss = mean_nll(right)

    return round(math.exp((log_min + log_max) / 2.0), 6)


def expected_calibration_error(
    confidences: Sequence[float],
    correct: Sequence[bool],
    bin_count: int = 10,
) -> float:
    confidence_values = np.asarray(confidences, dtype=np.float64)
    correct_values = np.asarray(correct, dtype=np.float64)
    if confidence_values.size == 0 or confidence_values.size != correct_values.size:
        raise ValueError("Confidence and correctness values must be non-empty and aligned.")
    if bin_count < 1:
        raise ValueError("At least one calibration bin is required.")

    error = 0.0
    for bin_index in range(bin_count):
        lower = bin_index / bin_count
        upper = (bin_index + 1) / bin_count
        in_bin = (confidence_values >= lower) & (
            confidence_values <= upper if bin_index == bin_count - 1 else confidence_values < upper
        )
        if np.any(in_bin):
            error += float(np.mean(in_bin)) * abs(
                float(np.mean(correct_values[in_bin]))
                - float(np.mean(confidence_values[in_bin]))
            )
    return error
