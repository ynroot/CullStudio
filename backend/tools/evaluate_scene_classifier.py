from __future__ import annotations

import argparse
import csv
import json
import sys
from collections import Counter
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

from app import config
from app.ai.model_manager import SCENE_PROMPTS, get_clip_bundle
from app.ai.scene_analyzer import scene_classification_outputs
from app.ai.scene_calibration import expected_calibration_error, fit_temperature, softmax


PROFILE_LABELS = [label for label, _prompts in SCENE_PROMPTS if label != "accidental"]


def _read_dataset(csv_path: Path) -> list[dict[str, Any]]:
    entries: list[dict[str, Any]] = []
    with csv_path.open("r", encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        if not {"image_path", "true_label"}.issubset(reader.fieldnames or []):
            raise ValueError("CSV must have image_path and true_label columns.")
        for line_number, row in enumerate(reader, start=2):
            image_path = Path((row.get("image_path") or "").strip()).expanduser()
            label = (row.get("true_label") or "").strip()
            if not image_path.is_absolute():
                image_path = csv_path.parent / image_path
            image_path = image_path.resolve()
            if not image_path.is_file():
                raise ValueError(f"Line {line_number}: image file not found: {image_path}")
            if label not in PROFILE_LABELS:
                raise ValueError(
                    f"Line {line_number}: true_label must be one of {', '.join(PROFILE_LABELS)}."
                )
            has_person = (row.get("has_person") or "").strip().lower() in {"1", "true", "yes"}
            entries.append(
                {"image_path": image_path, "true_label": label, "has_person": has_person}
            )
    if not entries:
        raise ValueError("CSV contains no labeled images.")
    return entries


def _output_label(label: str, has_person: bool) -> str:
    if label == "accidental":
        return "portrait" if has_person else "landscape"
    return label


def _classification_metrics(
    truth: list[str], predictions: list[str], labels: list[str]
) -> dict[str, Any]:
    confusion = {actual: {predicted: 0 for predicted in labels} for actual in labels}
    for actual, predicted in zip(truth, predictions):
        confusion[actual][predicted] += 1

    per_class: dict[str, dict[str, float | int]] = {}
    precisions = []
    recalls = []
    for label in labels:
        true_positive = confusion[label][label]
        false_positive = sum(confusion[actual][label] for actual in labels if actual != label)
        false_negative = sum(confusion[label][predicted] for predicted in labels if predicted != label)
        precision = true_positive / (true_positive + false_positive) if true_positive + false_positive else 0.0
        recall = true_positive / (true_positive + false_negative) if true_positive + false_negative else 0.0
        support = sum(confusion[label].values())
        per_class[label] = {
            "precision": round(precision, 4),
            "recall": round(recall, 4),
            "support": support,
        }
        if support:
            precisions.append(precision)
            recalls.append(recall)

    accuracy = sum(actual == predicted for actual, predicted in zip(truth, predictions)) / len(truth)
    return {
        "accuracy": round(accuracy, 4),
        "macro_precision": round(float(np.mean(precisions)), 4) if precisions else 0.0,
        "macro_recall": round(float(np.mean(recalls)), 4) if recalls else 0.0,
        "per_class": per_class,
        "confusion_matrix": confusion,
    }


def _evaluate(
    logits: list[np.ndarray],
    true_labels: list[str],
    has_person: list[bool],
    model_labels: list[str],
    temperature: float,
) -> dict[str, Any]:
    profile_labels = PROFILE_LABELS
    predicted_labels = []
    confidences = []
    for scores, person in zip(logits, has_person):
        probabilities = softmax(scores, temperature)
        top_index = int(np.argmax(scores))
        category = model_labels[top_index]
        predicted_labels.append(_output_label(category, person))
        confidences.append(0.0 if category == "accidental" else float(probabilities[top_index]))
    return {
        **_classification_metrics(true_labels, predicted_labels, profile_labels),
        "top_label_ece": round(
            expected_calibration_error(
                confidences,
                [actual == predicted for actual, predicted in zip(true_labels, predicted_labels)],
            ),
            4,
        ),
    }


def _classify_dataset(
    entries: list[dict[str, Any]], model_labels: list[str]
) -> tuple[list[np.ndarray], list[str], list[bool]]:
    logits: list[np.ndarray] = []
    truth: list[str] = []
    person_flags: list[bool] = []
    for entry in entries:
        with Image.open(entry["image_path"]) as image:
            output = scene_classification_outputs(image.convert("RGB"))
        if output is None:
            raise RuntimeError("OpenCLIP became unavailable during evaluation.")
        labels, raw_logits, _probabilities, _embedding, _similarities = output
        if labels != model_labels:
            raise RuntimeError("Model class labels do not match the scene prompt definitions.")
        logits.append(raw_logits)
        truth.append(entry["true_label"])
        person_flags.append(entry["has_person"])
    return logits, truth, person_flags


def evaluate(csv_path: Path, validation_csv: Path | None = None) -> dict[str, Any]:
    if get_clip_bundle() is None:
        raise RuntimeError(
            "OpenCLIP is unavailable. Load the scene model before evaluating; fallback "
            "embeddings cannot produce scene-classification metrics."
        )

    entries = _read_dataset(csv_path)
    validation_entries = _read_dataset(validation_csv) if validation_csv else entries
    model_labels = [label for label, _prompts in SCENE_PROMPTS]
    label_indices = {label: index for index, label in enumerate(model_labels)}
    fit_logits, fit_truth, fit_person_flags = _classify_dataset(entries, model_labels)
    validation_logits, validation_truth, validation_person_flags = _classify_dataset(
        validation_entries, model_labels
    )
    true_indices = [label_indices[label] for label in fit_truth]
    recommended_temperature = fit_temperature(fit_logits, true_indices)
    return {
        "fit_image_count": len(entries),
        "evaluation_image_count": len(validation_entries),
        "evaluation_set": "separate_validation" if validation_csv else "calibration_in_sample",
        "model": f"{config.CLIP_MODEL_NAME}/{config.CLIP_PRETRAINED}",
        "configured_temperature": config.SCENE_CONFIDENCE_TEMPERATURE,
        "recommended_temperature": recommended_temperature,
        "calibration_metrics_before": _evaluate(
            fit_logits, fit_truth, fit_person_flags, model_labels, config.SCENE_CONFIDENCE_TEMPERATURE
        ),
        "calibration_metrics_after": _evaluate(
            fit_logits, fit_truth, fit_person_flags, model_labels, recommended_temperature
        ),
        "evaluation_metrics_before": _evaluate(
            validation_logits,
            validation_truth,
            validation_person_flags,
            model_labels,
            config.SCENE_CONFIDENCE_TEMPERATURE,
        ),
        "evaluation_metrics_after": _evaluate(
            validation_logits,
            validation_truth,
            validation_person_flags,
            model_labels,
            recommended_temperature,
        ),
        "classes": PROFILE_LABELS,
        "evaluation_class_counts": dict(Counter(validation_truth)),
        "note": (
            "Use --validation-csv with photos not used for fitting before applying the "
            "temperature. Calibration-set metrics are in-sample."
        ),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Evaluate and temperature-calibrate scene confidence.")
    parser.add_argument("labels_csv", type=Path, help="CSV with image_path,true_label[,has_person].")
    parser.add_argument(
        "--validation-csv",
        type=Path,
        help="Separate labeled holdout CSV for unbiased post-calibration metrics.",
    )
    parser.add_argument("--output", type=Path, help="Optional path for the JSON report.")
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Save the fitted temperature for future runs of the app.",
    )
    args = parser.parse_args()

    try:
        report = evaluate(
            args.labels_csv.expanduser().resolve(),
            args.validation_csv.expanduser().resolve() if args.validation_csv else None,
        )
    except (OSError, ValueError, RuntimeError) as exc:
        print(f"Evaluation failed: {exc}", file=sys.stderr)
        return 1

    formatted = json.dumps(report, indent=2, ensure_ascii=False)
    print(formatted)
    if args.output:
        output_path = args.output.expanduser().resolve()
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_text(formatted + "\n", encoding="utf-8")
        print(f"\nReport written to {output_path}")
    if args.apply:
        config.SCENE_CALIBRATION_PATH.parent.mkdir(parents=True, exist_ok=True)
        config.SCENE_CALIBRATION_PATH.write_text(
            json.dumps({"temperature": report["recommended_temperature"]}, indent=2) + "\n",
            encoding="utf-8",
        )
        print(f"Calibration applied for future runs: {config.SCENE_CALIBRATION_PATH}")
    print(
        "\nApply the fitted temperature with --apply, or set "
        f"CULLSTUDIO_SCENE_CONFIDENCE_TEMPERATURE={report['recommended_temperature']}."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
