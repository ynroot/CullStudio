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
    if (
        isinstance(emb_a, np.ndarray)
        and isinstance(emb_b, np.ndarray)
        and emb_a.ndim == 1
        and emb_b.ndim == 1
        and emb_a.size
        and emb_a.shape == emb_b.shape
    ):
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

    return _merge_distant_duplicates(clusters, similarity_threshold)


def _merge_distant_duplicates(
    clusters: List[List[Dict[str, Any]]],
    similarity_threshold: float,
) -> List[List[Dict[str, Any]]]:
    """Merge stacks whose anchors are near-identical, wherever they sit.

    Burst clustering above only compares against the last few stacks, which
    is right for time-window grouping but misses exact/near-exact duplicates
    separated by many other photos (re-imports, copied files, shuffled
    albums). A very high anchor similarity is strong enough evidence on its
    own, so merge those stacks regardless of distance or capture time.
    """
    if len(clusters) < 2:
        return clusters
    # Tilted/cropped/edited copies of the same photo score a little below
    # exact duplicates, so the distant bar sits closer to the burst
    # threshold (0.90 on Balanced) while staying well above the similarity
    # of merely similar scenes.
    very_high = min(0.94, similarity_threshold + 0.04)
    anchors = [cluster[0] for cluster in clusters]

    # Union-find over cluster indexes.
    parent = list(range(len(clusters)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    def union(i: int, j: int) -> None:
        ri, rj = find(i), find(j)
        if ri != rj:
            parent[max(ri, rj)] = min(ri, rj)

    # Fast path: identical dHash means identical structure.
    by_dhash: Dict[str, int] = {}
    for i, anchor in enumerate(anchors):
        dh = anchor.get("dhash_int") or ""
        if dh:
            if dh in by_dhash:
                union(i, by_dhash[dh])
            else:
                by_dhash[dh] = i

    # Vectorized anchor-vs-anchor similarity when embeddings are
    # available. Embeddings can mix dimensions in one album (384-dim
    # fallback for photos analyzed while CLIP was unavailable, 512-dim
    # CLIP for the rest), so stack only same-shape groups -- a single
    # np.stack over mixed shapes raises and would fail the whole cull.
    # _visual_similarity = 0.80*cos + 0.20*dhash_sim, so reaching
    # very_high needs cos >= (very_high - 0.20) / 0.80; use that as a
    # prefilter and confirm candidates with the exact blended
    # similarity. Cross-dimension pairs get dHash-only comparison
    # below, exactly as _visual_similarity defines it.
    embeddings = [a.get("embedding") for a in anchors]
    cos_floor = max(0.0, (very_high - 0.20) / 0.80)
    by_shape: Dict[tuple, List[int]] = {}
    for i, emb in enumerate(embeddings):
        if isinstance(emb, np.ndarray) and emb.ndim == 1 and emb.size:
            by_shape.setdefault(emb.shape, []).append(i)
    for indexes in by_shape.values():
        if len(indexes) < 2:
            continue
        matrix = np.stack([embeddings[i] for i in indexes]).astype(np.float32)
        chunk = 512
        for start in range(0, len(indexes), chunk):
            sims = matrix[start:start + chunk] @ matrix.T
            for offset in range(sims.shape[0]):
                i = indexes[start + offset]
                for local_j in np.flatnonzero(sims[offset, start + offset + 1:] >= cos_floor):
                    j = indexes[start + offset + 1 + int(local_j)]
                    # Also require a near-identical embedding on its own, so
                    # merely similar scenes with a coincidentally close
                    # dHash stay separate (cos ~0.91 / dHash ~0.94 /
                    # blended ~0.92 must NOT merge). Rescue band: a
                    # same-shape pair just under the cos guard still
                    # merges when structure is near-identical -- cos
                    # >= 0.92 with dHash at/above the distant bar, or
                    # dHash within 1 bit -- and the blended similarity
                    # clears very_high, matching what a cross-shape
                    # pair with the same dHash would do.
                    cos_sim = float(sims[offset, start + offset + 1 + int(local_j)])
                    if find(i) == find(j) or cos_sim < cos_floor:
                        continue
                    dh_sim = _dhash_similarity(
                        anchors[i].get("dhash_int", ""), anchors[j].get("dhash_int", "")
                    )
                    blended = 0.80 * max(0.0, cos_sim) + 0.20 * dh_sim
                    if blended < very_high:
                        continue
                    if (
                        cos_sim >= 0.94
                        or (cos_sim >= 0.92 and dh_sim >= very_high)
                        or dh_sim >= 1.0 - 1.0 / 64.0
                    ):
                        union(i, j)

    # dHash-only pass for pairs the embedding pass cannot compare
    # (different dimensions, or a missing embedding). Reaching
    # very_high on dHash alone means only a few of 64 bits can differ, so
    # splitting the hash into chunks guarantees one identical chunk
    # (pigeonhole) -- bucket by chunk instead of comparing all pairs.
    def _shape_of(i: int) -> Optional[tuple]:
        # Same eligibility as the by_shape embedding pass: only a
        # non-empty 1-D embedding counts as a shape. 0-d/2-d/empty
        # embeddings fall through to the dHash-only pass instead of
        # being skipped as "same shape already handled".
        emb = embeddings[i]
        if isinstance(emb, np.ndarray) and emb.ndim == 1 and emb.size:
            return emb.shape
        return None

    # At the usual thresholds very_high >= 0.90, so at most 6 bits can
    # differ and 7 chunks suffice. For unusually low thresholds the
    # pigeonhole shortcut stops helping; fall back to direct pairwise
    # comparison of cross-dimension pairs only.
    max_dhash_distance = int((1.0 - very_high) * 64)
    if max_dhash_distance > 10:
        for i in range(len(anchors)):
            for j in range(i + 1, len(anchors)):
                if _shape_of(i) is not None and _shape_of(i) == _shape_of(j):
                    continue
                if find(i) != find(j) and _visual_similarity(anchors[i], anchors[j]) >= very_high:
                    union(i, j)
        chunk_buckets = {}
    else:
        chunk_count = max_dhash_distance + 1
        chunk_width = (64 + chunk_count - 1) // chunk_count
        chunk_mask = (1 << chunk_width) - 1
        chunk_buckets = {}
        for i, anchor in enumerate(anchors):
            dh = anchor.get("dhash_int") or ""
            if len(dh) != 16:
                continue
            try:
                value = int(dh, 16)
            except ValueError:
                continue
            for chunk_idx in range(chunk_count):
                shift = chunk_idx * chunk_width
                chunk_buckets.setdefault((chunk_idx, (value >> shift) & chunk_mask), []).append(i)
    seen_pairs = set()
    for bucket in chunk_buckets.values():
        if len(bucket) < 2:
            continue
        for pos_a in range(len(bucket)):
            for pos_b in range(pos_a + 1, len(bucket)):
                i, j = bucket[pos_a], bucket[pos_b]
                if i == j or (i, j) in seen_pairs:
                    continue
                seen_pairs.add((i, j))
                if _shape_of(i) is not None and _shape_of(i) == _shape_of(j):
                    continue  # same-dimension pair already handled above
                if find(i) != find(j) and _visual_similarity(anchors[i], anchors[j]) >= very_high:
                    union(i, j)

    merged: Dict[int, List[Dict[str, Any]]] = {}
    for i, cluster in enumerate(clusters):
        merged.setdefault(find(i), []).extend(cluster)
    result = list(merged.values())
    for cluster in result:
        cluster.sort(
            key=lambda p: (float(p.get("captured_ts", 0.0)), str(p.get("file_name", "")), int(p["id"]))
        )
    result.sort(key=lambda c: (float(c[0].get("captured_ts", 0.0)), str(c[0].get("file_name", "")), int(c[0]["id"])))
    return result
