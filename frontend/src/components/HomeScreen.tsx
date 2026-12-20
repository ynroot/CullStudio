import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Cpu,
  FolderPlus,
  Layers,
  Loader2,
  ScrollText,
  Settings,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import darkModeIcon from "../../../icon/darkMode.png";
import clairModeIcon from "../../../icon/clairMode.png";
import { AIHealth, AlbumSummary } from "../types/cull";
import { LanguageSelect, useI18n } from "../i18n";
import { CullLogsModal } from "./CullLogsModal";

interface ImportSelection {
  folderPath?: string;
  selectedFiles?: string[];
}

interface HomeScreenProps {
  albums: AlbumSummary[];
  health: AIHealth | null;
  homeError?: boolean;
  onRetryHome?: () => void;
  onOpenAlbum: (albumId: number) => void;
  onDeleteAlbum: (albumId: number) => Promise<void>;
  onCancelAlbum: (albumId: number) => Promise<void>;
  onOpenImport: (selection?: ImportSelection) => void;
  onWarmupModels: () => Promise<void>;
  onOpenPreferences: () => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  albums,
  health,
  homeError,
  onRetryHome,
  onOpenAlbum,
  onDeleteAlbum,
  onCancelAlbum,
  onOpenImport,
  onWarmupModels,
  onOpenPreferences,
}) => {
  const { t } = useI18n();
  const [warming, setWarming] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionAlbumId, setActionAlbumId] = useState<number | null>(null);
  const [showLogs, setShowLogs] = useState(false);
  const [albumToDelete, setAlbumToDelete] = useState<AlbumSummary | null>(null);
  const [deletingAlbumId, setDeletingAlbumId] = useState<number | null>(null);
  const deletingRef = useRef(false);

  useEffect(() => {
    if (!albumToDelete) return;
    const onKeyDown = (e: KeyboardEvent) => {
      // While the delete is in flight the dialog must stay put:
      // closing it would hide the outcome (and any error).
      if (e.key === "Escape" && !deletingRef.current) setAlbumToDelete(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [albumToDelete]);

  const handleWarmup = async () => {
    setWarming(true);
    try {
      await onWarmupModels();
    } finally {
      setWarming(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const api = window.cullAPI;
    if (!api?.isElectron) {
      onOpenImport();
      return;
    }
    const paths = Array.from(e.dataTransfer.files)
      .map((file) => api.getPathForFile(file))
      .filter(Boolean);
    const resolved = await api.resolvePaths(paths);
    if (resolved) {
      onOpenImport({
        folderPath: resolved.folderPath,
        selectedFiles: resolved.isFileSelection ? resolved.selectedFiles : undefined,
      });
      return;
    }
    onOpenImport();
  };

  const handleCancelAlbum = async (albumId: number) => {
    setActionAlbumId(albumId);
    setActionError(null);
    try {
      await onCancelAlbum(albumId);
    } catch (err) {
      setActionError(err instanceof Error ? t(err.message) : t("Não foi possível cancelar a análise."));
    } finally {
      setActionAlbumId(null);
    }
  };

  const handleDeleteAlbum = async (albumId: number) => {
    if (deletingRef.current) return; // re-entry guard (double click / Enter)
    deletingRef.current = true;
    setDeletingAlbumId(albumId);
    setActionAlbumId(albumId);
    setActionError(null);
    try {
      await onDeleteAlbum(albumId);
      setAlbumToDelete(null);
    } catch (err) {
      setActionError(err instanceof Error ? t(err.message) : t("Não foi possível apagar o álbum."));
    } finally {
      deletingRef.current = false;
      setDeletingAlbumId(null);
      setActionAlbumId(null);
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0d0f14] text-zinc-100 overflow-y-auto">
      {/* Top macOS drag bar */}
      <header className="drag-region flex items-center justify-between px-6 pt-4 pb-3 border-b border-zinc-800/80 bg-[#11141c]">
        <div className="flex items-center gap-3 pl-16">
          <picture className="h-10 w-10 shrink-0">
            <source media="(prefers-color-scheme: dark)" srcSet={darkModeIcon} />
            <img src={clairModeIcon} alt="" className="h-full w-full object-contain" />
          </picture>
          <div>
            <h1 className="text-base font-bold tracking-tight text-white">CullStudio</h1>
            <p className="text-[11px] text-zinc-400">{t("CullStudio · Triagem de fotografias com IA")}</p>
          </div>
        </div>

        <div className="no-drag flex items-center gap-3">
          <button
            onClick={onOpenPreferences}
            aria-label={t("Preferências")}
            title={t("Preferências")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700/80 bg-zinc-800/70 hover:bg-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 transition"
          >
            <Settings className="w-3.5 h-3.5 text-zinc-300" />
            {t("Preferências")}
          </button>
          <LanguageSelect />
          <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-[#0d0f14] px-3 py-1.5 text-xs text-zinc-300">
            <Cpu className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              {health?.ai.mps_available ? t("Apple Silicon MPS") : t("CPU Vision")} ·{" "}
              {health?.ai.face_landmarker_cached ? t("MediaPipe Ready") : t("Fallback/Auto")}
              {health?.ai.clip_error ? (
                <span className="text-amber-400" title={health.ai.clip_error}>
                  {" "}· {t("Scene AI unavailable — basic mode")}
                </span>
              ) : null}
            </span>
          </div>
          <button
            onClick={() => setShowLogs(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700/80 bg-zinc-800/70 hover:bg-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 transition"
          >
            <ScrollText className="w-3.5 h-3.5 text-emerald-400" />
            {t("Cull logs")}
          </button>
          <button
            onClick={handleWarmup}
            disabled={warming}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700/80 bg-zinc-800/70 hover:bg-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 transition"
          >
            {warming ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
            )}
            {warming ? t("A preparar modelos...") : t("Pré-carregar IA")}
          </button>
          <button
            onClick={() => onOpenImport()}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-semibold text-zinc-950 transition shadow-lg shadow-emerald-500/20"
          >
            <FolderPlus className="w-4 h-4" />
            {t("Novo Álbum")}
          </button>
        </div>
      </header>
      {showLogs && <CullLogsModal onClose={() => setShowLogs(false)} />}

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-8 space-y-8">
        {/* Drop Zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          onClick={() => onOpenImport()}
          className={`cursor-pointer rounded-2xl border-2 border-dashed p-8 text-center transition ${
            dragOver
              ? "border-emerald-400 bg-emerald-500/10"
              : "border-zinc-800 bg-[#12151e] hover:border-zinc-700 hover:bg-[#151924]"
          }`}
        >
          <UploadCloud className="w-10 h-10 text-emerald-400 mx-auto mb-3" />
          <h2 className="text-base font-semibold text-zinc-100">
            {t("Arrasta uma pasta ou fotografias, ou clica para importar")}
          </h2>
          <p className="text-xs text-zinc-400 mt-1">
            {t("Suporta RAW (CR2, CR3, NEF, ARW, RAF, ORF, DNG), JPEG, HEIC e PNG · Agrupamento automático de pares RAW+JPEG")}
          </p>
        </div>

        {/* Recent Albums */}
        <section>
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-400">
              {t("Álbuns Recentes ({count})", { count: albums.length })}
            </h3>
          </div>
          {homeError && (
            <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              <span>{t("Não foi possível ligar ao backend. A tentar novamente…")}</span>
              <button
                onClick={onRetryHome}
                className="shrink-0 rounded-md border border-amber-400/50 px-2 py-1 font-medium hover:bg-amber-400/10 transition"
              >
                {t("Tentar novamente")}
              </button>
            </div>
          )}
          {actionError && (
            <div className="mb-3 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {actionError}
            </div>
          )}

          {albums.length === 0 ? (
            <div className="rounded-2xl border border-zinc-800/80 bg-[#12151e] p-10 text-center text-sm text-zinc-500">
              {t("Ainda não criaste nenhum álbum. Clica em Novo Álbum para começar o teu primeiro culling com IA.")}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {albums.map((alb) => {
                const pct =
                  alb.total_photos > 0
                    ? Math.round((alb.analyzed_photos / alb.total_photos) * 100)
                    : 0;
                return (
                  <div
                    key={alb.id}
                    onClick={() => onOpenAlbum(alb.id)}
                    className="group cursor-pointer rounded-2xl border border-zinc-800/90 bg-[#141822] hover:border-emerald-500/50 hover:bg-[#171c28] p-5 transition flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="font-semibold text-zinc-100 group-hover:text-emerald-300 transition line-clamp-1">
                            {alb.name}
                          </h4>
                          <p className="text-[11px] text-zinc-500 mt-0.5 line-clamp-1">
                            {alb.folder_path}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {(alb.status === "scanning" || alb.status === "analyzing") && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleCancelAlbum(alb.id);
                              }}
                              disabled={actionAlbumId === alb.id}
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-amber-300 hover:bg-amber-500/10 disabled:opacity-50"
                              title={t("Cancelar análise")}
                            >
                              <X className="h-3.5 w-3.5" />
                              {t("Cancelar")}
                            </button>
                          )}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setActionError(null);
                              setAlbumToDelete(alb);
                            }}
                            disabled={actionAlbumId === alb.id}
                            className="p-1.5 rounded-lg text-zinc-600 hover:text-rose-400 hover:bg-rose-500/10 transition"
                            title={t("Apagar álbum")}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5 mt-3">
                        <span className="rounded-md bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-300 uppercase">
                          {t(alb.settings.session_profile)}
                        </span>
                        <span className="rounded-md bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-300 uppercase">
                          {t(alb.settings.aggressiveness)}
                        </span>
                      </div>
                    </div>

                    <div className="mt-5">
                      {alb.status === "analyzing" || alb.status === "scanning" ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs text-amber-300">
                            <span className="inline-flex items-center gap-1.5">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              {alb.status === "scanning" ? t("A indexar...") : t("A analisar com IA...")}
                            </span>
                            <span>
                              {alb.analyzed_photos}/{alb.total_photos} ({pct}%)
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                            <div
                              className="h-full bg-emerald-400 transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      ) : alb.status === "error" ? (
                        <div className="text-xs text-rose-400">
                          {t("Erro: {message}", { message: t(alb.error_message ?? "") })}
                        </div>
                      ) : alb.status === "cancelled" ? (
                        <div className="text-xs text-amber-300">
                          {t("Análise cancelada · {analyzed}/{total} fotos analisadas", {
                            analyzed: alb.analyzed_photos,
                            total: alb.total_photos,
                          })}
                        </div>
                      ) : (
                        <div className="grid grid-cols-3 gap-2 pt-3 border-t border-zinc-800/80 text-center">
                          <div>
                            <div className="text-sm font-bold text-emerald-400 flex items-center justify-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {alb.selected_count}
                            </div>
                            <div className="text-[10px] text-zinc-500">{t("Selecionadas")}</div>
                          </div>
                          <div>
                            <div className="text-sm font-bold text-amber-400 flex items-center justify-center gap-1">
                              <Layers className="w-3.5 h-3.5" />
                              {alb.duplicate_count}
                            </div>
                            <div className="text-[10px] text-zinc-500">{t("Duplicados")}</div>
                          </div>
                          <div>
                            <div className="text-sm font-bold text-zinc-300">{alb.total_photos}</div>
                            <div className="text-[10px] text-zinc-500">{t("Total")}</div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      {albumToDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => {
            if (!deletingRef.current) setAlbumToDelete(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-album-title"
            className="w-full max-w-md rounded-2xl border border-zinc-700 bg-[#141720] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="delete-album-title" className="text-base font-semibold text-zinc-100">
              {t("Apagar o álbum \u201c{name}\u201d?", { name: albumToDelete.name })}
            </h2>
            <p className="mt-3 text-sm leading-6 text-zinc-300">
              {t(
                "Serão apagados o álbum, as classificações e a análise de {count} fotografias. Os ficheiros originais permanecem no disco e não são alterados.",
                { count: albumToDelete.total_photos }
              )}
            </p>
            {actionError && (
              <p role="alert" className="mt-3 rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {actionError}
              </p>
            )}
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setAlbumToDelete(null)}
                disabled={deletingAlbumId === albumToDelete.id}
                className="rounded-xl px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
              >
                {t("Cancelar")}
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteAlbum(albumToDelete.id)}
                disabled={deletingAlbumId === albumToDelete.id}
                className="rounded-xl bg-rose-500 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
              >
                {deletingAlbumId === albumToDelete.id ? t("A apagar...") : t("Apagar álbum")}
              </button>
            </div>
          </div>
        </div>
      )}
      </main>
    </div>
  );
};
