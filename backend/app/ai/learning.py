from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any, Dict, Iterable, List, Optional, Tuple

import numpy as np


MIN_SIMILARITY = 0.92
MAX_NEIGHBORS = 3
_LABEL_KEYS = ("category_correction", "person_correction")


@dataclass
class _ExampleGroup:
    """Correction examples sharing one embedding dimension.

    ``matrix`` rows are L2-normalized once, when the examples are
    prepared, instead of on every photo of every listing request.
    Row order matches the order examples were supplied in, which the
    neighbour tie-breaking below relies on.
    """

    ids: np.ndarray
    matrix: np.ndarray
    labels: Dict[str, List[Any]] = field(default_factory=dict)
    label_masks: Dict[str, np.ndarray] = field(default_factory=dict)


@dataclass
class PreparedExamples:
    groups: List[_ExampleGroup] = field(default_factory=list)

    def __bool__(self) -> bool:
        return bool(self.groups)


def _normalized(vector: np.ndarray) -> Optional[np.ndarray]:
    vector = np.asarray(vector, dtype=np.float32).reshape(-1)
    norm = float(np.linalg.norm(vector))
    if norm <= 1e-8:
        return None
    return vector / norm


def prepare_learning_examples(
    examples: Iterable[Dict[str, Any]],
) -> PreparedExamples:
    """Normalize correction examples once for reuse across many photos."""
    by_dim: Dict[int, List[Tuple[int, np.ndarray, Dict[str, Any]]]] = defaultdict(list)
    for example in examples:
        if all(example.get(key) is None for key in _LABEL_KEYS):
            continue
        candidate = _normalized(np.asarray(example["embedding"], dtype=np.float32))
        if candidate is None:
            continue
        by_dim[candidate.size].append(
            (
                int(example["id"]),
                candidate,
                {key: example.get(key) for key in _LABEL_KEYS},
            )
        )

    groups: List[_ExampleGroup] = []
    for entries in by_dim.values():
        groups.append(
            _ExampleGroup(
                ids=np.array([entry[0] for entry in entries], dtype=np.int64),
                matrix=np.stack([entry[1] for entry in entries]),
                labels={
                    key: [entry[2][key] for entry in entries] for key in _LABEL_KEYS
                },
                label_masks={
                    key: np.array(
                        [entry[2][key] is not None for entry in entries], dtype=bool
                    )
                    for key in _LABEL_KEYS
                },
            )
        )
    return PreparedExamples(groups=groups)


def _recommend_from_similarities(
    similarities: np.ndarray,
    labels: List[Any],
    label_mask: Optional[np.ndarray] = None,
) -> Optional[Tuple[Any, float]]:
    """Pick a label from precomputed similarities, in example order.

    Mirrors the original semantics exactly: keep similarities >=
    MIN_SIMILARITY, sort descending (stable, so ties keep example
    order), take MAX_NEIGHBORS, vote weighted by similarity, require
    the winner to hold at least 75% of the vote.
    """
    if label_mask is not None:
        similarities = np.where(label_mask, similarities, -np.inf)
    candidate_idx = np.flatnonzero(similarities >= MIN_SIMILARITY)
    if candidate_idx.size == 0:
        return None
    order = candidate_idx[np.argsort(-similarities[candidate_idx], kind="stable")]
    neighbors = [(labels[i], float(similarities[i])) for i in order[:MAX_NEIGHBORS]]
    votes: Dict[Any, float] = defaultdict(float)
    for label, similarity in neighbors:
        votes[label] += similarity
    winner = max(votes, key=votes.get)
    vote_total = sum(votes.values())
    if votes[winner] / vote_total < 0.75:
        return None
    winner_similarity = next(
        similarity for label, similarity in neighbors if label == winner
    )
    return winner, winner_similarity


def _suggest_for_vector(
    vector: np.ndarray,
    photo_id: int,
    prepared: PreparedExamples,
) -> Dict[str, Any]:
    suggestions: Dict[str, Any] = {}
    for group in prepared.groups:
        if group.matrix.shape[1] != vector.size:
            continue
        similarities = group.matrix @ vector
        # A photo never learns from itself.
        similarities = np.where(group.ids == photo_id, -np.inf, similarities)
        category = _recommend_from_similarities(
            similarities,
            group.labels["category_correction"],
            group.label_masks["category_correction"],
        )
        if category is not None and "learned_category" not in suggestions:
            suggestions["learned_category"] = category[0]
            suggestions["learned_category_similarity"] = round(category[1], 4)
        person = _recommend_from_similarities(
            similarities,
            group.labels["person_correction"],
            group.label_masks["person_correction"],
        )
        if person is not None and "learned_person" not in suggestions:
            suggestions["learned_person"] = bool(person[0])
            suggestions["learned_person_similarity"] = round(person[1], 4)
        if "learned_category" in suggestions and "learned_person" in suggestions:
            break
    return suggestions


def suggest_corrections_prepared(
    embedding: Optional[np.ndarray],
    prepared: PreparedExamples,
    photo_id: int,
) -> Dict[str, Any]:
    if embedding is None or not prepared:
        return {}
    vector = _normalized(np.asarray(embedding, dtype=np.float32))
    if vector is None:
        return {}
    return _suggest_for_vector(vector, photo_id, prepared)


def suggest_corrections_batch(
    embeddings: List[Optional[np.ndarray]],
    photo_ids: List[int],
    prepared: PreparedExamples,
) -> List[Dict[str, Any]]:
    """Suggestions for many photos with one matrix multiply per group.

    Equivalent to calling :func:`suggest_corrections_prepared` per
    photo; photos without a usable embedding get ``{}``.
    """
    results: List[Dict[str, Any]] = [{} for _ in embeddings]
    if not prepared:
        return results

    # Normalize each photo once and bucket by dimension.
    by_dim: Dict[int, List[Tuple[int, np.ndarray]]] = defaultdict(list)
    for index, embedding in enumerate(embeddings):
        if embedding is None:
            continue
        vector = _normalized(np.asarray(embedding, dtype=np.float32))
        if vector is not None:
            by_dim[vector.size].append((index, vector))

    groups_by_dim = {group.matrix.shape[1]: group for group in prepared.groups}
    for dim, entries in by_dim.items():
        group = groups_by_dim.get(dim)
        if group is None:
            continue
        photos_matrix = np.stack([entry[1] for entry in entries])
        # (photos, examples) cosine similarities in one multiply.
        all_similarities = photos_matrix @ group.matrix.T
        for row, (index, _vector) in enumerate(entries):
            similarities = all_similarities[row].copy()
            similarities[group.ids == photo_ids[index]] = -np.inf
            suggestions: Dict[str, Any] = {}
            category = _recommend_from_similarities(
                similarities,
                group.labels["category_correction"],
                group.label_masks["category_correction"],
            )
            if category is not None:
                suggestions["learned_category"] = category[0]
                suggestions["learned_category_similarity"] = round(category[1], 4)
            person = _recommend_from_similarities(
                similarities,
                group.labels["person_correction"],
                group.label_masks["person_correction"],
            )
            if person is not None:
                suggestions["learned_person"] = bool(person[0])
                suggestions["learned_person_similarity"] = round(person[1], 4)
            results[index] = suggestions
    return results


def suggest_corrections(
    embedding: Optional[np.ndarray],
    examples: Iterable[Dict[str, Any]],
    photo_id: int,
) -> Dict[str, Any]:
    if embedding is None:
        return {}
    return suggest_corrections_prepared(
        embedding, prepare_learning_examples(examples), photo_id
    )
