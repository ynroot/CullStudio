import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, getApiBase } from "../api/client";
import { SocketProgressEvent, useAlbumSocket } from "../hooks/useAlbumSocket";
import { useKeyboardShortcuts } from "../hooks/useKeyboardShortcuts";
import {
  AlbumSummary,
  ColorLabel,
  CullingSettings,
  FilterState,
  isRejectedPhoto,
  MAX_COMPARE_PHOTOS,
  Photo,
  SceneCategory,
  UserFlag,
  ViewMode,
} from "../types/cull";
import { CompareView } from "./CompareView";
import { CullingSettingsModal } from "./CullingSettingsModal";
import { ExportModal } from "./ExportModal";
import { Filmstrip } from "./Filmstrip";
import { FilterSidebar } from "./FilterSidebar";
import { GridView } from "./GridView";
import { InspectorPanel } from "./InspectorPanel";
import { LoupeView } from "./LoupeView";
import { TopToolbar } from "./TopToolbar";
import { useI18n } from "../i18n";

type PhotoPatch = { rating?: number; color_label?: ColorLabel; user_flag?: UserFlag };

interface WorkspaceProps {
  albumId: number;
  onBack: () => void;
  preferencesOpen: boolean;
  onOpenPreferences: () => void;
}

const DEFAULT_FILTERS: FilterState = {
  statusFilter: "all",
  flagFilter: "all",
  ratingFilter: 0,
  colorFilter: "all",
  categoryFilter: "all",
  lensFilter: "all",
  cameraFilter: "all",
  isoFilter: "all",
  focalFilter: "all", apertureFilter: "all", shutterFilter: "all",
  onlyWithFaces: false,
  searchQuery: "",
  sortBy: "capture",
};

/** Photo that took the selected photo's place in the previous
 * filtered list: the next neighbor still visible, else the previous
 * one. Null when there is no previous context to anchor on. */
function neighborAfterRemoval(
  previousFiltered: Photo[],
  filtered: Photo[],
  selectedId: number | null
): Photo | null {
  if (selectedId === null || filtered.length === 0) return null;
  const prevIdx = previousFiltered.findIndex((p) => p.id === selectedId);
  if (prevIdx === -1) return null;
  const visible = new Set(filtered.map((p) => p.id));
  for (let i = prevIdx + 1; i < previousFiltered.length; i++) {
    if (visible.has(previousFiltered[i].id)) return previousFiltered[i];
  }
  for (let i = prevIdx - 1; i >= 0; i--) {
    if (visible.has(previousFiltered[i].id)) return previousFiltered[i];
  }
  return null;
}

/** Photos visible under the given filters, in display order.
 * Shared by the grid memo and by applyPhotos, which must compute
 * the filtered view of a freshly fetched list before state updates
 * (neighbor selection after a removal). */
function filterPhotos(photos: Photo[], filters: FilterState): Photo[] {
  const q = filters.searchQuery.trim().toLowerCase();
  const list = photos.filter((p) => {
    if (filters.statusFilter === "rejected_any") {
      if (!isRejectedPhoto(p)) return false;
    } else if (filters.statusFilter !== "all" && p.ai_status !== filters.statusFilter) {
      return false;
    }
    if (filters.flagFilter !== "all" && p.user_flag !== filters.flagFilter) return false;
    if (filters.ratingFilter > 0 && p.rating !== filters.ratingFilter) return false;
    if (filters.colorFilter !== "all" && p.color_label !== filters.colorFilter) return false;
    if (
      filters.categoryFilter !== "all" &&
      (p.category_correction ?? p.detected_category) !== filters.categoryFilter
    ) {
      return false;
    }
    if (filters.lensFilter !== "all" && p.lens_model !== filters.lensFilter) return false;
    if (filters.cameraFilter !== "all" && p.camera_model !== filters.cameraFilter) return false;
    if (filters.isoFilter === "high" && !(p.iso && p.iso >= 6400)) return false;
    if (filters.isoFilter === "low" && !(p.iso && p.iso <= 800)) return false;
    if (filters.focalFilter === "wide" && !(p.focal_length && p.focal_length < 35)) return false;
    if (filters.focalFilter === "normal" && !(p.focal_length && p.focal_length >= 35 && p.focal_length < 85)) return false;
      if (filters.apertureFilter !== 'all') { const a=p.aperture; if(a==null) return false; if(filters.apertureFilter==='wide'&&!(a<=2.8)) return false; if(filters.apertureFilter==='mid'&&!(a>2.8&&a<8)) return false; if(filters.apertureFilter==='narrow'&&!(a>=8)) return false; }
      if (filters.shutterFilter !== 'all') { const sh=p.shutter_speed||''; const m=sh.match(/^1\/(\d+)/); const long=parseFloat(sh); const d=m?parseInt(m[1]):(long>=0.5?1:null); if(d==null) return false; if(filters.shutterFilter==='slow'&&!(d<60)) return false; if(filters.shutterFilter==='fast'&&!(d>=250)) return false; }
    if (filters.focalFilter === "tele" && !(p.focal_length && p.focal_length >= 85)) return false;
    if (filters.onlyWithFaces && p.face_count === 0) return false;
    if (q && !p.file_name.toLowerCase().includes(q)) return false;
    return true;
  });
  if (filters.sortBy === "score") {
    return [...list].sort((a, b) => b.overall_score - a.overall_score);
  }
  if (filters.sortBy === "sharpness") {
    return [...list].sort((a, b) => {
      const sa = a.face_count > 0 ? a.eye_sharpness : a.subject_sharpness;
      const sb = b.face_count > 0 ? b.eye_sharpness : b.subject_sharpness;
      return sb - sa;
    });
  }
  if (filters.sortBy === "name") {
    return [...list].sort((a, b) => a.file_name.localeCompare(b.file_name));
  }
  return list;
}

export const Workspace: React.FC<WorkspaceProps> = ({ albumId, onBack, preferencesOpen, onOpenPreferences }) => {
  const { t } = useI18n();
  const [apiBase, setApiBase] = useState("");
  const [album, setAlbum] = useState<AlbumSummary | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [collapseStacks, setCollapseStacks] = useState(true);
  const [expandedStacks, setExpandedStacks] = useState<Set<number>>(new Set());
  const [thumbSize, setThumbSize] = useState(215);
  const [eyeZoomActive, setEyeZoomActive] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState(() => {
    try { return localStorage.getItem("cullstudio-auto-advance") === "1"; }
    catch { return false; }
  });
  const undoStack = useRef<Array<{ photoId: number; before: PhotoPatch; after: PhotoPatch }>>([]);
  const redoStack = useRef<Array<{ photoId: number; before: PhotoPatch; after: PhotoPatch }>>([]);
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [compareSelectionIds, setCompareSelectionIds] = useState<number[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [showExport, setShowExport] = useState(false);
  // True while Export/Remove waits for patch saves to settle;
  // shortcuts are disabled so no new patch slips in between the
  // flush finishing and the dialog opening.
  const [patchFlushing, setPatchFlushing] = useState(false);
  const [isReanalyzing, setIsReanalyzing] = useState(false);
  const [removePhotoIds, setRemovePhotoIds] = useState<number[] | null>(null);
  const [removingPhotos, setRemovingPhotos] = useState(false);
  const [sendFilesToTrash, setSendFilesToTrash] = useState(false);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [operationMessage, setOperationMessage] = useState<string | null>(null);
  const [operationWarning, setOperationWarning] = useState<string | null>(null);

  const refreshTimer = useRef<number | null>(null);
  const gridScrollTop = useRef(0);
  // During analysis the full photo list is the expensive payload
  // (megabytes for a large album). Refresh it at most every 10s, or
  // sooner once a material number of new photos has been analyzed;
  // the album summary (counts/status) stays fresh on every poll.
  const lastPhotosFetchAt = useRef(0);
  const lastPhotosAnalyzed = useRef(0);
  // Local rating/flag/color patches not yet confirmed by the server,
  // re-applied over any photo reload that raced with them.
  const dirtyPatches = useRef(new Map<number, PhotoPatch>());
  // Last server-confirmed value per photo/field. A failed patch
  // reverts to THIS, read at failure time -- not to the optimistic
  // value captured when the patch started. That is what makes
  // chained patches settle on the DB state: A(0->3) then B(3->4)
  // both failing reverts B to the confirmed 0, never back to the
  // never-saved 3; A succeeding then B failing reverts to 3.
  const confirmedValues = useRef(new Map<number, PhotoPatch>());
  // Patch saves for one photo run strictly in issue order, so the
  // DB and the confirmed values can never be overwritten by an
  // older request landing after a newer one.
  const patchQueues = useRef(new Map<number, Promise<void>>());
  // Per-photo, per-field patch sequence: a failed save may only revert
  // fields no newer patch has superseded.
  const patchSequences = useRef(
    new Map<number, { rating?: number; color_label?: number; user_flag?: number }>()
  );
  const patchCounter = useRef(0);
  // Monotonic event sequence shared by photo fetches and patch
  // settles. A fetch stamps its start; a patch stamps each field
  // when it settles (saved, or reverted after failure). A reload
  // whose snapshot began BEFORE a field settled must not overwrite
  // that field -- in the UI or in confirmedValues -- with its
  // stale pre-patch value. Dirty (unsettled) fields are already
  // protected by dirtyPatches; this covers the settle-then-stale-
  // reload race after the dirty entry is gone.
  const eventSequence = useRef(0);
  const settledSequences = useRef(
    new Map<number, { rating?: number; color_label?: number; user_flag?: number }>()
  );
  // Fetch-vs-fetch ordering: start sequence of the newest photo
  // fetch already applied. A fetch that began before it (loadData
  // and loadPhotos share the sequence) may resolve later with an
  // older snapshot and must not overwrite the newer state -- photos,
  // confirmed values, or selection. Equal sequence is the same
  // fetch (sequences are issued once, by increment), so it applies.
  const lastAppliedFetchSeq = useRef(0);
  // Latest render values for async handlers that must act on the
  // post-flush state, not the closure they were created in.
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const filteredPhotosRef = useRef<Photo[]>([]);
  const displayPhotosRef = useRef<Photo[]>([]);
  const compareSelectionIdsRef = useRef<number[]>([]);
  compareSelectionIdsRef.current = compareSelectionIds;
  // Previous filtered list + filters, so when the selected photo
  // leaves the set because of its own patch (X under Picks, rating
  // change under the exact-star filter) selection moves to the photo
  // that took its place instead of jumping back to the first photo.
  const prevFilteredRef = useRef<Photo[]>([]);
  const prevFiltersRef = useRef<FilterState | null>(null);

  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  const applyPhotos = useCallback(
    (
      phs: Photo[],
      fetchStartSeq = 0,
      context?: { prevFiltered: Photo[]; prevSelectedId: number | null }
    ) => {
      // Stale fetch resolving after a newer one applied: drop it
      // whole, before it can touch confirmed values or selection.
      // The removal-context load stamps its sequence when it starts
      // (after the removal completes), so it is the newest fetch
      // and applies with its neighbor context intact.
      if (fetchStartSeq < lastAppliedFetchSeq.current) return;
      lastAppliedFetchSeq.current = fetchStartSeq;
      const merged = phs.map((ph) => {
        const dirty = dirtyPatches.current.get(ph.id);
        const settled = settledSequences.current.get(ph.id);
        const confirmed = { ...confirmedValues.current.get(ph.id) };
        const overrides: PhotoPatch = {};
        for (const key of ["rating", "color_label", "user_flag"] as const) {
          if (dirty && key in dirty) {
            // Unsettled optimistic value wins; confirmed base stays.
            (overrides as Record<string, unknown>)[key] = dirty[key];
          } else if (
            settled?.[key] !== undefined &&
            settled[key] > fetchStartSeq &&
            key in confirmed
          ) {
            // Confirmed after this fetch began: the fetched value
            // is a stale snapshot, keep the confirmed one.
            (overrides as Record<string, unknown>)[key] = confirmed[key];
          } else {
            (confirmed as Record<string, unknown>)[key] = ph[key];
          }
        }
        confirmedValues.current.set(ph.id, confirmed);
        return Object.keys(overrides).length ? { ...ph, ...overrides } : ph;
      });
      setPhotos(merged);
      const prevSelectedId = context?.prevSelectedId ?? selectedIdRef.current;
      if (prevSelectedId !== null && merged.some((p) => p.id === prevSelectedId)) {
        setSelectedId(prevSelectedId);
        return;
      }
      // Selected photo is gone from the album (actual removal, not
      // just filtered out): move to the neighbor that took its
      // place in the previous filtered list, not back to the first
      // photo. Falls back to the first filtered photo when there
      // is no previous context (initial load).
      const filteredMerged = filterPhotos(merged, filtersRef.current);
      const neighbor = neighborAfterRemoval(
        context?.prevFiltered ?? prevFilteredRef.current,
        filteredMerged,
        prevSelectedId
      );
      setSelectedId((neighbor ?? filteredMerged[0])?.id ?? null);
    },
    []
  );

  const loadPhotos = useCallback(async () => {
    const fetchStartSeq = ++eventSequence.current;
    const phs = await api.getPhotos(albumId);
    lastPhotosFetchAt.current = Date.now();
    applyPhotos(phs, fetchStartSeq);
    return phs;
  }, [albumId, applyPhotos]);

  const loadData = useCallback(
    async (context?: { prevFiltered: Photo[]; prevSelectedId: number | null }) => {
      const fetchStartSeq = ++eventSequence.current;
      const [alb, phs] = await Promise.all([
        api.getAlbum(albumId),
        api.getPhotos(albumId),
      ]);
      lastPhotosFetchAt.current = Date.now();
      lastPhotosAnalyzed.current = alb.analyzed_photos;
      setAlbum(alb);
      applyPhotos(phs, fetchStartSeq, context);
    },
    [albumId, applyPhotos]
  );

  const maybeRefreshPhotos = useCallback(
    async (analyzed: number, total: number) => {
      const now = Date.now();
      const materialJump = Math.max(50, Math.floor(total * 0.05));
      const dueByTime = now - lastPhotosFetchAt.current >= 10000;
      const dueByProgress = analyzed - lastPhotosAnalyzed.current >= materialJump;
      if (!dueByTime && !dueByProgress) return;
      lastPhotosFetchAt.current = now;
      lastPhotosAnalyzed.current = analyzed;
      await loadPhotos();
    },
    [loadPhotos]
  );

  useEffect(() => {
    getApiBase().then(setApiBase);
    // If the album no longer exists (404), go back home instead of
    // staying on the loading screen forever.
    loadData().catch(() => onBackRef.current());
  }, [loadData]);

  // Poll only the album summary while scanning/analyzing as backup to
  // the WebSocket; photos refresh on the slower cadence above, and a
  // status transition triggers one full reload.
  useEffect(() => {
    if (
      !album ||
      (!isReanalyzing && album.status !== "scanning" && album.status !== "analyzing")
    ) {
      return;
    }
    const id = window.setInterval(async () => {
      const alb = await api.getAlbum(albumId);
      setAlbum(alb);
      if (alb.status !== "scanning" && alb.status !== "analyzing") {
        setIsReanalyzing(false);
        loadData();
      } else {
        maybeRefreshPhotos(alb.analyzed_photos, alb.total_photos);
      }
    }, 2000);
    return () => window.clearInterval(id);
  }, [album?.status, albumId, isReanalyzing, loadData, maybeRefreshPhotos]);

  const handleSocketEvent = useCallback(
    (ev: SocketProgressEvent) => {
      if (ev.type === "progress") {
        setAlbum((prev) =>
          prev
            ? {
                ...prev,
                status: "analyzing",
                analyzed_photos: ev.analyzed ?? prev.analyzed_photos,
                total_photos: ev.total ?? prev.total_photos,
              }
            : prev
        );
        if (!refreshTimer.current) {
          refreshTimer.current = window.setTimeout(() => {
            refreshTimer.current = null;
            maybeRefreshPhotos(ev.analyzed ?? 0, ev.total ?? 0);
          }, 1200);
        }
      } else if (ev.type === "error") {
        setIsReanalyzing(false);
        setOperationError(ev.error || t("A reanálise falhou."));
        loadData();
      } else if (ev.type === "complete" || ev.type === "cull_updated") {
        if (ev.type === "complete") setIsReanalyzing(false);
        loadData();
      }
    },
    [loadData, maybeRefreshPhotos, t]
  );

  useAlbumSocket(albumId, handleSocketEvent);

  const filteredPhotos = useMemo(
    () => filterPhotos(photos, filters),
    [photos, filters]
  );
  filteredPhotosRef.current = filteredPhotos;

  const hasActiveFilters =
    filters.statusFilter !== "all" ||
    filters.flagFilter !== "all" ||
    filters.ratingFilter > 0 ||
    filters.colorFilter !== "all" ||
    filters.categoryFilter !== "all" ||
    filters.lensFilter !== "all" || filters.cameraFilter !== "all" || filters.isoFilter !== "all" || filters.focalFilter !== "all" || filters.apertureFilter !== "all" || filters.shutterFilter !== "all" ||
    filters.onlyWithFaces ||
    filters.searchQuery.trim() !== "";

  // The active photo must always be one the current filters show:
  // otherwise P/X/stars would silently hit a photo hidden by the
  // filters while the grid displays a different set.
  const activePhoto = useMemo(() => {
    const selected = filteredPhotos.find((p) => p.id === selectedId);
    if (selected) return selected;
    // Selected photo just left the set: if the filters themselves did
    // not change, it left because of its own patch/removal, so the
    // neighbor that took its place is active even before the clamp
    // effect below stores it. A genuine filter change starts at the
    // first photo of the new set.
    if (prevFiltersRef.current === filters) {
      const neighbor = neighborAfterRemoval(prevFilteredRef.current, filteredPhotos, selectedId);
      if (neighbor) return filteredPhotos.find((p) => p.id === neighbor.id) ?? neighbor;
    }
    return filteredPhotos[0] ?? null;
  }, [filteredPhotos, selectedId, filters]);

  // Keep the stored selection clamped to the filtered set so grid,
  // Loupe, Inspector and keyboard actions all agree. Compare
  // selection is intentionally left untouched.
  useEffect(() => {
    const filtersChanged = prevFiltersRef.current !== filters;
    if (filteredPhotos.some((p) => p.id === selectedId)) {
      prevFilteredRef.current = filteredPhotos;
      prevFiltersRef.current = filters;
      return;
    }
    if (filteredPhotos.length === 0) {
      // Keep the previous list as neighbor context if photos come
      // back under the same filters; record the filters so a later
      // genuine filter change still starts from the first photo.
      prevFiltersRef.current = filters;
      return;
    }
    const neighbor = filtersChanged
      ? null
      : neighborAfterRemoval(prevFilteredRef.current, filteredPhotos, selectedId);
    prevFilteredRef.current = filteredPhotos;
    prevFiltersRef.current = filters;
    setSelectedId((neighbor ?? filteredPhotos[0]).id);
  }, [filteredPhotos, selectedId, filters]);

  const compareCandidates = useMemo(() => {
    const byId = new Map(photos.map((p) => [p.id, p]));
    return compareIds.map((id) => byId.get(id)).filter((p): p is Photo => Boolean(p));
  }, [photos, compareIds]);

  const applyPhotoPatch = useCallback(
    (
      photoId: number,
      patch: PhotoPatch
    ): Promise<boolean> => {
      const previous = photos.find((p) => p.id === photoId);
      const patchKeys = Object.keys(patch) as Array<keyof PhotoPatch>;
      // Seed the confirmed base from the loaded photo the first time
      // a field is patched; afterwards only a successful save (or a
      // server reload of a non-dirty field) may move it.
      const confirmed = { ...confirmedValues.current.get(photoId) };
      if (previous) {
        for (const key of patchKeys) {
          if (!(key in confirmed)) {
            (confirmed as Record<string, unknown>)[key] = previous[key];
          }
        }
        confirmedValues.current.set(photoId, confirmed);
      }
      const sequence = ++patchCounter.current;
      const sequences = { ...patchSequences.current.get(photoId) };
      for (const key of patchKeys) sequences[key] = sequence;
      patchSequences.current.set(photoId, sequences);
      const isCurrentField = (key: keyof PhotoPatch) =>
        patchSequences.current.get(photoId)?.[key] === sequence;
      dirtyPatches.current.set(photoId, {
        ...dirtyPatches.current.get(photoId),
        ...patch,
      });
      setPhotos((prev) =>
        prev.map((p) => (p.id === photoId ? { ...p, ...patch } : p))
      );
      const recordSettled = (keys: Array<keyof PhotoPatch>) => {
        if (keys.length === 0) return;
        const stamp = ++eventSequence.current;
        const settled = { ...settledSequences.current.get(photoId) };
        for (const key of keys) settled[key] = stamp;
        settledSequences.current.set(photoId, settled);
      };
      let saveOk = true;
      const save = async (): Promise<void> => {
        try {
          await api.batchUpdatePhotos(albumId, { photo_ids: [photoId], ...patch });
          const nextConfirmed = { ...confirmedValues.current.get(photoId) };
          for (const key of patchKeys) {
            (nextConfirmed as Record<string, unknown>)[key] = patch[key];
          }
          confirmedValues.current.set(photoId, nextConfirmed);
          recordSettled(patchKeys);
        } catch {
          saveOk = false;
          // Never leave the UI showing a pick/star the backend did
          // not save. Revert only fields no newer patch superseded,
          // and revert them to the last CONFIRMED value read now:
          // if an earlier chained patch succeeded, that is its
          // value; if it also failed, it is the original DB value.
          // A superseded failure stays silent here -- the newer
          // patch's own settle decides the final state and banner.
          const revertKeys = patchKeys.filter(isCurrentField);
          if (revertKeys.length > 0) {
            const confirmedNow = confirmedValues.current.get(photoId);
            setPhotos((prev) =>
              prev.map((p) => {
                if (p.id !== photoId) return p;
                const reverted = { ...p };
                for (const key of revertKeys) {
                  if (p[key] === patch[key] && confirmedNow && key in confirmedNow) {
                    (reverted as Record<string, unknown>)[key] = confirmedNow[key];
                  }
                }
                return reverted;
              })
            );
            setOperationError(
              t("Não foi possível guardar a alteração. A fotografia voltou ao estado anterior.")
            );
            // The reverted confirmed value is the settled state: a
            // stale reload must not resurrect the unsaved value.
            recordSettled(revertKeys);
          }
        } finally {
          // Drop only this patch's dirty fields; a newer in-flight
          // patch on the same photo keeps its entry.
          const dirty = dirtyPatches.current.get(photoId);
          if (dirty) {
            const remaining = { ...dirty };
            for (const key of patchKeys) {
              if (isCurrentField(key) && remaining[key] === patch[key]) {
                delete remaining[key];
              }
            }
            if (Object.keys(remaining).length === 0) {
              dirtyPatches.current.delete(photoId);
            } else {
              dirtyPatches.current.set(photoId, remaining);
            }
          }
        }
      };
      const queued = (patchQueues.current.get(photoId) ?? Promise.resolve()).then(save);
      patchQueues.current.set(photoId, queued);
      void queued.finally(() => {
        if (patchQueues.current.get(photoId) === queued) {
          patchQueues.current.delete(photoId);
        }
      });
      return queued.then(() => saveOk);
    },
    [albumId, photos, t]
  );

  const updatePhotoPatch = useCallback(
    async (photoId: number, patch: PhotoPatch) => {
      const previous = photos.find((ph) => ph.id === photoId);
      const before: PhotoPatch = {};
      let changed = false;
      if (previous) {
        for (const key of Object.keys(patch) as Array<keyof PhotoPatch>) {
          (before as Record<string, unknown>)[key] = previous[key];
          if (previous[key] !== patch[key]) changed = true;
        }
      }
      const ok = await applyPhotoPatch(photoId, patch);
      if (ok && previous && changed) {
        undoStack.current.push({ photoId, before, after: patch });
        if (undoStack.current.length > 200) undoStack.current.shift();
        redoStack.current = [];
      }
      return ok;
    },
    [photos, applyPhotoPatch]
  );

  useEffect(() => {
    undoStack.current = [];
    redoStack.current = [];
  }, [albumId]);

  const undoPatch = useCallback(() => {
    const entry = undoStack.current.pop();
    if (!entry) return;
    redoStack.current.push(entry);
    if (displayPhotosRef.current.some((ph) => ph.id === entry.photoId)) {
      setSelectedId(entry.photoId);
    }
    setOperationMessage(t("Desfeito."));
    void applyPhotoPatch(entry.photoId, entry.before);
  }, [applyPhotoPatch]);

  const redoPatch = useCallback(() => {
    const entry = redoStack.current.pop();
    if (!entry) return;
    undoStack.current.push(entry);
    if (displayPhotosRef.current.some((ph) => ph.id === entry.photoId)) {
      setSelectedId(entry.photoId);
    }
    setOperationMessage(t("Refeito."));
    void applyPhotoPatch(entry.photoId, entry.after);
  }, [applyPhotoPatch]);

  const toggleAutoAdvance = useCallback(() => {
    setAutoAdvance((prev) => {
      const next = !prev;
      try { localStorage.setItem("cullstudio-auto-advance", next ? "1" : "0"); } catch { /* ignore */ }
      setOperationMessage(
        next ? t("Avanço automático ligado (A).") : t("Avanço automático desligado (A).")
      );
      return next;
    });
  }, [t]);

  // Wait until every queued rating/flag/color save has settled.
  // Export counts and remove sets are computed from UI state, so
  // opening either while saves are in flight could act on values
  // the DB does not have (or that are about to revert on failure,
  // which already shows its banner during the flush). Loop, since
  // a patch issued while waiting joins the queue. Note: quit-time
  // flushing is not attempted -- beforeunload cannot await, and
  // there is no existing Electron close hook to piggyback on.
  const flushPatchQueues = useCallback(async () => {
    while (patchQueues.current.size > 0) {
      await Promise.all([...patchQueues.current.values()]);
    }
  }, []);

  const openExport = useCallback(async () => {
    setPatchFlushing(true);
    try {
      await flushPatchQueues();
      setShowExport(true);
    } finally {
      setPatchFlushing(false);
    }
  }, [flushPatchQueues]);

  const openRemoveFiltered = useCallback(async () => {
    setSendFilesToTrash(false);
    setOperationError(null);
    setPatchFlushing(true);
    try {
      await flushPatchQueues();
      // Recompute after the flush: a failed save may have reverted
      // a photo out of the filtered set about to be removed.
      setRemovePhotoIds(filteredPhotosRef.current.map((photo) => photo.id));
    } finally {
      setPatchFlushing(false);
    }
  }, [flushPatchQueues]);

  const openRemoveSelected = useCallback(async () => {
    setSendFilesToTrash(false);
    setOperationError(null);
    setPatchFlushing(true);
    try {
      await flushPatchQueues();
      setRemovePhotoIds([...compareSelectionIdsRef.current]);
    } finally {
      setPatchFlushing(false);
    }
  }, [flushPatchQueues]);

  const openCompareForPhoto = useCallback(
    (photo: Photo) => {
      let ids: number[] = [];
      if (photo.stack_id && photo.stack_size > 1) {
        ids = photos
          .filter((p) => p.stack_id === photo.stack_id)
          .slice(0, MAX_COMPARE_PHOTOS)
          .map((p) => p.id);
      } else {
        const idx = filteredPhotos.findIndex((p) => p.id === photo.id);
        const slice = filteredPhotos.slice(Math.max(0, idx), Math.max(0, idx) + 2);
        if (slice.length < 2 && idx > 0) {
          ids = filteredPhotos.slice(idx - 1, idx + 1).map((p) => p.id);
        } else {
          ids = slice.map((p) => p.id);
        }
      }
      setCompareIds(ids);
      setViewMode("compare");
    },
    [photos, filteredPhotos]
  );

  const toggleCompareSelection = useCallback((photoId: number) => {
    setCompareSelectionIds((previous) => {
      if (previous.includes(photoId)) {
        return previous.filter((id) => id !== photoId);
      }
      if (previous.length >= MAX_COMPARE_PHOTOS) return previous;
      return [...previous, photoId];
    });
  }, []);

  const compareSelectedPhotos = useCallback(() => {
    if (compareSelectionIds.length < 2) return;
    setCompareIds(compareSelectionIds.slice(0, MAX_COMPARE_PHOTOS));
    setViewMode("compare");
  }, [compareSelectionIds]);

  const displayPhotos = useMemo(() => {
    if (!collapseStacks) return filteredPhotos;
    const seen = new Set<number>(); const rep = new Map<number, (typeof filteredPhotos)[number]>();
    for (const p of filteredPhotos) if (p.stack_id && p.stack_size > 1) { const c = rep.get(p.stack_id); if (!c || (p.is_stack_key && !c.is_stack_key) || p.overall_score > c.overall_score) rep.set(p.stack_id, p); }
    const list: typeof filteredPhotos = [];
    for (const p of filteredPhotos) {
      if (p.stack_id && p.stack_size > 1 && !expandedStacks.has(p.stack_id)) { if (seen.has(p.stack_id)) continue; seen.add(p.stack_id); list.push(rep.get(p.stack_id) || p); }
      else list.push(p);
    }
    return list;
  }, [filteredPhotos, collapseStacks, expandedStacks]);

  displayPhotosRef.current = displayPhotos;
  const navigate = useCallback(
    (delta: number) => {
      if (displayPhotos.length === 0) return;
      let curIdx = displayPhotos.findIndex((p) => p.id === activePhoto?.id);
      if (curIdx === -1) {
        const allIdx = filteredPhotos.findIndex((p) => p.id === activePhoto?.id);
        const pos = new Map(filteredPhotos.map((p, i) => [p.id, i]));
        curIdx = displayPhotos.findIndex((p) => (pos.get(p.id) ?? -1) >= allIdx);
        if (curIdx === -1) curIdx = displayPhotos.length - 1;
        if (delta < 0) curIdx = Math.max(0, curIdx - 1);
        setSelectedId(displayPhotos[curIdx].id);
        return;
      }
      const nextIdx = Math.max(0, Math.min(displayPhotos.length - 1, curIdx + delta));
      setSelectedId(displayPhotos[nextIdx].id);
    },
    [displayPhotos, filteredPhotos, activePhoto?.id]
  );

  const openLoupeForPhoto = useCallback((photoId: number) => {
    setSelectedId(photoId);
    setViewMode("loupe");
  }, []);

  const setPhotoFlag = useCallback(
    (photoId: number, flag: UserFlag) => {
      updatePhotoPatch(photoId, { user_flag: flag });
    },
    [updatePhotoPatch]
  );

  const toggleStack = useCallback((stackId: number) => {
    setExpandedStacks((prev) => {
      const next = new Set(prev);
      if (next.has(stackId)) next.delete(stackId);
      else next.add(stackId);
      return next;
    });
  }, []);

  useKeyboardShortcuts({
    enabled:
      !showSettings &&
      !showExport &&
      !preferencesOpen &&
      removePhotoIds === null &&
      !patchFlushing,
    onNavigate: navigate,
    onNavigateVertical: (direction) => {
      if (viewMode !== "grid") { navigate(direction); return; }
      const cards = Array.from(document.querySelectorAll<HTMLElement>("[data-photo-id]"));
      const firstTop = cards[0]?.offsetTop ?? 0;
      const columns = Math.max(1, cards.filter((c) => c.offsetTop === firstTop).length);
      navigate(direction * columns);
    },
    onSetRating: (r) => {
      if (activePhoto) {
        updatePhotoPatch(activePhoto.id, { rating: r });
        if (autoAdvance) navigate(1);
      }
    },
    onSetColor: (c) => {
      if (activePhoto) {
        updatePhotoPatch(activePhoto.id, {
          color_label: activePhoto.color_label === c ? "none" : c,
        });
        if (autoAdvance) navigate(1);
      }
    },
    onSetFlag: (f) => {
      if (activePhoto) {
        updatePhotoPatch(activePhoto.id, { user_flag: f });
        if (autoAdvance) navigate(1);
      }
    },
    onUndo: undoPatch,
    onRedo: redoPatch,
    onToggleAutoAdvance: toggleAutoAdvance,
    onSetViewMode: (m) => {
      if (m === "compare" && activePhoto) openCompareForPhoto(activePhoto);
      else setViewMode(m);
    },
    onToggleLoupe: () => setViewMode((m) => (m === "loupe" ? "grid" : "loupe")),
    onToggleCompare: () => {
      if (viewMode === "compare") setViewMode("grid");
      else if (activePhoto) openCompareForPhoto(activePhoto);
    },
    onToggleEyeZoom: () => {
      if (viewMode !== "loupe") setViewMode("loupe");
      setEyeZoomActive((z) => !z);
    },
    onToggleStackExpand: () => {
      if (activePhoto?.stack_id) toggleStack(activePhoto.stack_id);
    },
  });

  const handleApplySettings = async (next: CullingSettings) => {
    const updatedAlbum = await api.recullAlbum(albumId, next);
    setAlbum(updatedAlbum);
    await loadData();
  };

  const handleReanalyze = async () => {
    if (!window.confirm(t("Reanalisar todas as fotografias e atualizar cenas e rostos?"))) return;
    setIsReanalyzing(true);
    setOperationError(null);
    try {
      const updatedAlbum = await api.reanalyzeAlbum(albumId);
      setAlbum(updatedAlbum);
      if (updatedAlbum.status !== "analyzing") setIsReanalyzing(false);
      await loadData();
    } catch (error) {
      setIsReanalyzing(false);
      setOperationError(error instanceof Error ? error.message : t("A reanálise falhou."));
    }
  };

  const handlePhotoCorrection = async (
    photoId: number,
    patch: { category_correction?: SceneCategory | null; person_correction?: boolean | null }
  ) => {
    setOperationError(null);
    try {
      await api.correctPhotoAnalysis(albumId, photoId, patch);
      await loadData();
    } catch (error) {
      setOperationError(error instanceof Error ? error.message : t("Não foi possível guardar a correção."));
    }
  };

  const handleRemovePhotos = async (photoIds: number[], sendToTrash: boolean) => {
    if (photoIds.length === 0) return;
    const removedIds = new Set(photoIds);
    // Neighbor context captured before the removal reload, so
    // selection lands on the photo that took the removed photo's
    // place instead of jumping to the first photo.
    const removalContext = {
      prevFiltered: filteredPhotos,
      prevSelectedId: selectedId,
    };
    setRemovingPhotos(true);
    setOperationError(null);
    setOperationMessage(null);
    setOperationWarning(null);
    try {
      await flushPatchQueues();
      const result = await api.removeAlbumPhotos(albumId, photoIds, sendToTrash);
      setRemovePhotoIds(null);
      setSendFilesToTrash(false);
      setCompareIds((current) => current.filter((id) => !removedIds.has(id)));
      setCompareSelectionIds((current) => current.filter((id) => !removedIds.has(id)));
      setOperationMessage(
        sendToTrash
          ? t("{count} fotografias removidas; {files} ficheiros originais enviados para a Lixeira.", {
              count: result.removed_count,
              files: result.trashed_files,
            })
          : t("{count} fotografias removidas do álbum. Os ficheiros originais permanecem no disco.", {
              count: result.removed_count,
            })
      );
      if (result.warnings.length > 0) {
        const shown = result.warnings.slice(0, 5);
        const omitted = result.warnings.length - shown.length;
        setOperationWarning(
          t("Alguns ficheiros não foram enviados para a Lixeira; verifica estes caminhos: {paths}", {
            paths:
              shown.join(", ") +
              (omitted > 0 ? ` (${t("e mais {count} avisos", { count: omitted })})` : ""),
          })
        );
      }
      await loadData(removalContext);
    } catch (error) {
      setOperationError(
        t(
          error instanceof Error
            ? error.message
            : "Não foi possível remover as fotografias do álbum."
        )
      );
    } finally {
      setRemovingPhotos(false);
    }
  };

  if (!album) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[#0d0f14] text-sm text-zinc-400">
        {t("A carregar álbum...")}
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0d0f14] text-zinc-100 overflow-hidden">
      <TopToolbar
        album={album}
        viewMode={viewMode}
        onChangeViewMode={(m) => {
          if (m === "compare" && activePhoto) openCompareForPhoto(activePhoto);
          else setViewMode(m);
        }}
        collapseStacks={collapseStacks}
        onToggleCollapseStacks={() => setCollapseStacks((c) => !c)}
        thumbSize={thumbSize}
        onChangeThumbSize={setThumbSize}
        onBack={onBack}
        onOpenSettings={() => setShowSettings(true)}
        onOpenPreferences={onOpenPreferences}
        onOpenExport={() => void openExport()}
        onReanalyze={handleReanalyze}
        isReanalyzing={isReanalyzing}
        canRemoveFiltered={hasActiveFilters}
        filteredPhotoCount={filteredPhotos.length}
        onRemoveFiltered={() => void openRemoveFiltered()}
      />

      {operationMessage && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 border-b border-emerald-500/30 bg-emerald-950/60 px-4 py-2 text-xs text-emerald-200"
        >
          <span>{operationMessage}</span>
          <button onClick={() => setOperationMessage(null)} className="text-emerald-100 hover:text-white">
            {t("Fechar")}
          </button>
        </div>
      )}

      {operationError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 border-b border-rose-500/30 bg-rose-950/60 px-4 py-2 text-xs text-rose-200"
        >
          <span>{t("Erro: {message}", { message: operationError })}</span>
          <button onClick={() => setOperationError(null)} className="text-rose-100 hover:text-white">
            {t("Fechar")}
          </button>
        </div>
      )}

      {operationWarning && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-950/60 px-4 py-2 text-xs text-amber-200"
        >
          <span>{operationWarning}</span>
          <button onClick={() => setOperationWarning(null)} className="text-amber-100 hover:text-white">
            {t("Fechar")}
          </button>
        </div>
      )}

      <div className="flex-1 flex min-h-0">
        <FilterSidebar
          photos={photos}
          visiblePhotos={filteredPhotos}
          apiBase={apiBase}
          selectedId={activePhoto?.id ?? null}
          filters={filters}
          onChange={setFilters}
          onNavigateToPhoto={(photo) => {
            setSelectedId(photo.id);
            const stackId = photo.stack_id;
            if (collapseStacks && stackId) {
              setExpandedStacks((prev) => new Set(prev).add(stackId));
            }
          }}
          onReset={() => setFilters(DEFAULT_FILTERS)}
        />

        <div className="flex-1 flex flex-col min-w-0">
          {viewMode === "grid" && (
            <GridView
              photos={filteredPhotos}
              apiBase={apiBase}
              selectedId={activePhoto?.id ?? null}
              thumbSize={thumbSize}
              collapseStacks={collapseStacks}
              expandedStacks={expandedStacks}
              compareSelectionIds={compareSelectionIds}
              restoreScrollTop={gridScrollTop.current}
              onScrollPositionChange={(scrollTop) => {
                gridScrollTop.current = scrollTop;
              }}
              onSelectPhoto={setSelectedId}
              onDoubleClickPhoto={openLoupeForPhoto}
              onToggleStack={toggleStack}
              onCompareStack={openCompareForPhoto}
              onToggleCompareSelection={toggleCompareSelection}
              onCompareSelected={compareSelectedPhotos}
              onClearCompareSelection={() => setCompareSelectionIds([])}
              onSetFlag={setPhotoFlag}
              onRemoveSelected={() => void openRemoveSelected()}
            />
          )}

          {viewMode === "loupe" && (
            <LoupeView
              photo={activePhoto}
              apiBase={apiBase}
              eyeZoomActive={eyeZoomActive}
              onToggleEyeZoom={() => setEyeZoomActive((z) => !z)}
              onPrev={() => navigate(-1)}
              onNext={() => navigate(1)}
            />
          )}

          {viewMode === "compare" && (
            <CompareView
              candidates={compareCandidates}
              apiBase={apiBase}
              selectedId={activePhoto?.id ?? null}
              onSelectPhoto={setSelectedId}
              onSetFlag={(pid, flag) => updatePhotoPatch(pid, { user_flag: flag })}
              onRemoveCandidate={(pid) =>
                setCompareIds((prev) => prev.filter((id) => id !== pid))
              }
            />
          )}

          <Filmstrip
            photos={displayPhotos}
            apiBase={apiBase}
            selectedId={activePhoto?.id ?? null}
            onSelect={setSelectedId}
          />
        </div>

        <InspectorPanel
          photo={activePhoto}
          apiBase={apiBase}
          correctionsDisabled={album.status === "scanning" || album.status === "analyzing"}
          onSetRating={(r) => activePhoto && updatePhotoPatch(activePhoto.id, { rating: r })}
          onSetColor={(c) => activePhoto && updatePhotoPatch(activePhoto.id, { color_label: c })}
          onSetFlag={(f) => activePhoto && updatePhotoPatch(activePhoto.id, { user_flag: f })}
          onCorrectCategory={(category) =>
            activePhoto &&
            handlePhotoCorrection(activePhoto.id, { category_correction: category })
          }
          onCorrectPerson={(personPresent) =>
            activePhoto &&
            handlePhotoCorrection(activePhoto.id, { person_correction: personPresent })
          }
        />
      </div>

      {showSettings && (
        <CullingSettingsModal
          settings={album.settings}
          onClose={() => setShowSettings(false)}
          onApply={handleApplySettings}
        />
      )}

      {showExport && (
        <ExportModal
          album={album}
          photos={photos}
          filteredPhotos={filteredPhotos}
          hasActiveFilters={hasActiveFilters}
          onClose={() => setShowExport(false)}
          onExportComplete={loadData}
        />
      )}

      {removePhotoIds !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="remove-photos-title"
            className="w-full max-w-md rounded-2xl border border-zinc-700 bg-[#141720] p-6 shadow-2xl"
          >
            <h2 id="remove-photos-title" className="text-base font-semibold text-zinc-100">
              {t("Remover fotografias do álbum?")}
            </h2>
            <p className="mt-3 text-sm leading-6 text-zinc-300">
              {sendFilesToTrash
                ? t(
                    "Serão removidas {count} fotografias do álbum e os ficheiros originais enviados para a Lixeira do sistema, incluindo RAW emparelhados. Podes restaurá-los a partir da Lixeira.",
                    { count: removePhotoIds.length }
                  )
                : t(
                    "Serão removidas {count} fotografias do álbum do CullStudio. Os ficheiros originais permanecem no disco; só são removidas as entradas do álbum, incluindo classificações e análise.",
                    { count: removePhotoIds.length }
                  )}
            </p>
            {operationError && (
              <p role="alert" className="mt-3 rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {operationError}
              </p>
            )}
            <label className="mt-4 flex cursor-pointer items-start gap-2 text-sm text-zinc-200">
              <input
                type="checkbox"
                checked={sendFilesToTrash}
                disabled={removingPhotos}
                onChange={(event) => setSendFilesToTrash(event.target.checked)}
                className="mt-0.5 rounded border-zinc-700 bg-zinc-900 text-rose-500 focus:ring-rose-500"
              />
              <span>{t("Enviar também os ficheiros originais para a Lixeira")}</span>
            </label>
            {sendFilesToTrash && (
              <p className="mt-2 text-xs leading-5 text-rose-300">
                {t(
                  "Os ficheiros também usados por outras fotografias do catálogo não podem ser enviados para a Lixeira. Remove primeiro essas entradas ou desmarca esta opção."
                )}
              </p>
            )}
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setRemovePhotoIds(null)}
                disabled={removingPhotos}
                className="rounded-xl px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
              >
                {t("Cancelar")}
              </button>
              <button
                type="button"
                onClick={() => handleRemovePhotos(removePhotoIds, sendFilesToTrash)}
                disabled={removingPhotos || removePhotoIds.length === 0}
                className="rounded-xl bg-rose-500 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
              >
                {removingPhotos
                  ? t("A remover...")
                  : t(
                      sendFilesToTrash
                        ? "Enviar para a Lixeira e remover do álbum"
                        : "Remover do álbum"
                    )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
