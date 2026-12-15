from __future__ import annotations

from typing import Any, Dict, List, Optional

import numpy as np


def _dhash_similarity(hex_a: str, hex_b: str) -> float:
    if not hex_a or not hex_b or len(hex_a) != len(hex_b):
        return 0.0
    try:
        xor_val = int(hex_a, 16) ^ int(hex_b, 16)
        dist = xor_val.bit_count()
        return max(0.0, 1.0 - (dist / 64.0))
    except Exception:
        return 0.0


def _visual_similarity(a: Dict[str, Any], b: Dict[str, Any]) -> float:
    emb_a: Optional[np.ndarray] = a.get("embedding")
    emb_b: Optional[np.ndarray] = b.get("embedding")
    dh_sim = _dhash_similarity(a.get("dhash_int", ""), b.get("dhash_int", ""))
    if emb_a is not None and emb_b is not None and emb_a.shape == emb_b.shape:
        cos_sim = float(np.clip(np.dot(emb_a, emb_b), -1.0, 1.0))
        # Blend semantic cosine similarity with structural dHash similarity
        return 0.80 * max(0.0, cos_sim) + 0.20 * dh_sim
    return dh_sim


def cluster_duplicates(
    photos: List[Dict[str, Any]],
    similarity_threshold: float = 0.86,
    time_window_sec: float = 12.0,
) -> List[List[Dict[str, Any]]]:
    """Groups photos into duplicate/burst stacks sorted chronologically."""
    if not photos:
        return []

    ordered = sorted(
        photos,
        key=lambda p: (float(p.get("captured_ts", 0.0)), str(p.get("file_name", "")), int(p["id"])),
    )

    clusters: List[List[Dict[str, Any]]] = []
    for photo in ordered:
        assigned = False
        # Compare against recent active clusters first (last 8 clusters)
        for cluster in reversed(clusters[-8:]):
            anchor = cluster[0]
            prev = cluster[-1]
            dt = abs(float(photo.get("captured_ts", 0.0)) - float(prev.get("captured_ts", 0.0)))
            sim_prev = _visual_similarity(photo, prev)
            sim_anchor = _visual_similarity(photo, anchor)

            within_time = time_window_sec <= 0 or dt <= time_window_sec
            very_high_sim = sim_anchor >= min(0.96, similarity_threshold + 0.07)

            if (within_time and sim_prev >= similarity_threshold and sim_anchor >= similarity_threshold - 0.03) or very_high_sim:
                cluster.append(photo)
                assigned = True
                break
        if not assigned:
            clusters.append([photo])

    return clusters
