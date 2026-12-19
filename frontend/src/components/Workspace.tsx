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
  onlyWithFaces: false,
  searchQuery: "",
  sortBy: "capture",
};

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
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [compareSelectionIds, setCompareSelectionIds] = useState<number[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [showExport, setShowExport] = useState(false);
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
  const dirtyPatches = useRef(
    new Map<number, { rating?: number; color_label?: ColorLabel; user_flag?: UserFlag }>()
  );

  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  const applyPhotos = useCallback((phs: Photo[]) => {
    const merged = dirtyPatches.current.size
      ? phs.map((p) => {
          const patch = dirtyPatches.current.get(p.id);
          return patch ? { ...p, ...patch } : p;
        })
      : phs;
    setPhotos(merged);
    setSelectedId((prev) => {
      if (prev && merged.some((p) => p.id === prev)) return prev;
      return merged[0]?.id ?? null;
    });
  }, []);

  const loadPhotos = useCallback(async () => {
    const phs = await api.getPhotos(albumId);
    lastPhotosFetchAt.current = Date.now();
    applyPhotos(phs);
    return phs;
  }, [albumId, applyPhotos]);

  const loadData = useCallback(async () => {
    const [alb, phs] = await Promise.all([
      api.getAlbum(albumId),
      api.getPhotos(albumId),
    ]);
    lastPhotosFetchAt.current = Date.now();
    lastPhotosAnalyzed.current = alb.analyzed_photos;
    setAlbum(alb);
    applyPhotos(phs);
  }, [albumId, applyPhotos]);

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

  const filteredPhotos = useMemo(() => {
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
  }, [photos, filters]);

  const hasActiveFilters =
    filters.statusFilter !== "all" ||
    filters.flagFilter !== "all" ||
    filters.ratingFilter > 0 ||
    filters.colorFilter !== "all" ||
    filters.categoryFilter !== "all" ||
    filters.lensFilter !== "all" ||
    filters.onlyWithFaces ||
    filters.searchQuery.trim() !== "";

  const activePhoto = useMemo(
    () => photos.find((p) => p.id === selectedId) ?? filteredPhotos[0] ?? null,
    [photos, filteredPhotos, selectedId]
  );

  const compareCandidates = useMemo(() => {
    const byId = new Map(photos.map((p) => [p.id, p]));
    return compareIds.map((id) => byId.get(id)).filter((p): p is Photo => Boolean(p));
  }, [photos, compareIds]);

  const selectedKeeperCount = useMemo(
    () =>
      photos.filter(
        (p) => p.user_flag === "pick" || (p.ai_status === "selected" && p.user_flag !== "reject")
      ).length,
    [photos]
  );

  const updatePhotoPatch = useCallback(
    async (
      photoId: number,
      patch: { rating?: number; color_label?: ColorLabel; user_flag?: UserFlag }
    ) => {
      dirtyPatches.current.set(photoId, {
        ...dirtyPatches.current.get(photoId),
        ...patch,
      });
      setPhotos((prev) =>
        prev.map((p) => (p.id === photoId ? { ...p, ...patch } : p))
      );
      try {
        await api.batchUpdatePhotos(albumId, { photo_ids: [photoId], ...patch });
      } finally {
        dirtyPatches.current.delete(photoId);
      }
    },
    [albumId]
  );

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

  const navigate = useCallback(
    (delta: number) => {
      if (filteredPhotos.length === 0) return;
      const curIdx = filteredPhotos.findIndex((p) => p.id === activePhoto?.id);
      const nextIdx =
        curIdx === -1
          ? 0
          : Math.max(0, Math.min(filteredPhotos.length - 1, curIdx + delta));
      setSelectedId(filteredPhotos[nextIdx].id);
    },
    [filteredPhotos, activePhoto?.id]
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
    enabled: !showSettings && !showExport && !preferencesOpen,
    onNavigate: navigate,
    onSetRating: (r) => {
      if (activePhoto) updatePhotoPatch(activePhoto.id, { rating: r });
    },
    onSetColor: (c) => {
      if (activePhoto) {
        updatePhotoPatch(activePhoto.id, {
          color_label: activePhoto.color_label === c ? "none" : c,
        });
      }
    },
    onSetFlag: (f) => {
      if (activePhoto) updatePhotoPatch(activePhoto.id, { user_flag: f });
    },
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
    setRemovingPhotos(true);
    setOperationError(null);
    setOperationMessage(null);
    setOperationWarning(null);
    try {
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
        setOperationWarning(
          t("Alguns ficheiros não foram enviados para a Lixeira; verifica estes caminhos: {paths}", {
            paths: result.warnings.join(", "),
          })
        );
      }
      await loadData();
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
        onOpenExport={() => setShowExport(true)}
        onReanalyze={handleReanalyze}
        isReanalyzing={isReanalyzing}
        canRemoveFiltered={hasActiveFilters}
        filteredPhotoCount={filteredPhotos.length}
        onRemoveFiltered={() => {
          setSendFilesToTrash(false);
          setOperationError(null);
          setRemovePhotoIds(filteredPhotos.map((photo) => photo.id));
        }}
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
              onRemoveSelected={() => {
                setSendFilesToTrash(false);
                setOperationError(null);
                setRemovePhotoIds([...compareSelectionIds]);
              }}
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
            photos={filteredPhotos}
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
          selectedCount={selectedKeeperCount}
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
