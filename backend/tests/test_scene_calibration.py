from __future__ import annotations

import numpy as np

from app.ai.scene_calibration import expected_calibration_error, fit_temperature, softmax


def _nll(logits: np.ndarray, true_indices: list[int], temperature: float) -> float:
    probabilities = np.stack([softmax(row, temperature) for row in logits])
    return float(-np.mean(np.log(probabilities[np.arange(len(true_indices)), true_indices])))


def test_temperature_fitting_reduces_labeled_negative_log_likelihood():
    logits = np.asarray([[5.0, 0.0], [0.0, 5.0], [2.0, 1.0]])
    true_indices = [1, 1, 0]

    temperature = fit_temperature(logits, true_indices)

    assert temperature > 1.0
    assert _nll(logits, true_indices, temperature) < _nll(logits, true_indices, 1.0)


def test_expected_calibration_error_is_zero_for_perfectly_calibrated_predictions():
    assert expected_calibration_error([0.0, 1.0], [False, True]) == 0.0
