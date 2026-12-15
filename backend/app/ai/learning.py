from __future__ import annotations

from collections import defaultdict
from typing import Any, Dict, Iterable, Optional, Tuple

import numpy as np


MIN_SIMILARITY = 0.92
MAX_NEIGHBORS = 3


def _recommend(
    embedding: np.ndarray,
    examples: Iterable[Dict[str, Any]],
    photo_id: int,
    label_key: str,
) -> Optional[Tuple[Any, float]]:
    vector = np.asarray(embedding, dtype=np.float32).reshape(-1)
    norm = float(np.linalg.norm(vector))
    if norm <= 1e-8:
        return None
    vector = vector / norm

    candidates = []
    for example in examples:
        if int(example["id"]) == photo_id or example.get(label_key) is None:
            continue
        candidate = np.asarray(example["embedding"], dtype=np.float32).reshape(-1)
        if candidate.size != vector.size:
            continue
        candidate_norm = float(np.linalg.norm(candidate))
        if candidate_norm <= 1e-8:
            continue
        similarity = float(np.dot(vector, candidate / candidate_norm))
        if similarity >= MIN_SIMILARITY:
            candidates.append((example[label_key], similarity))

    if not candidates:
        return None
    candidates.sort(key=lambda item: item[1], reverse=True)
    neighbors = candidates[:MAX_NEIGHBORS]
    votes: Dict[Any, float] = defaultdict(float)
    for label, similarity in neighbors:
        votes[label] += similarity
    winner = max(votes, key=votes.get)
    vote_total = sum(votes.values())
    if votes[winner] / vote_total < 0.75:
        return None
    winner_similarity = next(similarity for label, similarity in neighbors if label == winner)
    return winner, winner_similarity


def suggest_corrections(
    embedding: Optional[np.ndarray],
    examples: Iterable[Dict[str, Any]],
    photo_id: int,
) -> Dict[str, Any]:
    if embedding is None:
        return {}
    examples = list(examples)
    suggestions: Dict[str, Any] = {}
    category = _recommend(embedding, examples, photo_id, "category_correction")
    if category is not None:
        suggestions["learned_category"] = category[0]
        suggestions["learned_category_similarity"] = round(category[1], 4)
    person = _recommend(embedding, examples, photo_id, "person_correction")
    if person is not None:
        suggestions["learned_person"] = bool(person[0])
        suggestions["learned_person_similarity"] = round(person[1], 4)
    return suggestions
