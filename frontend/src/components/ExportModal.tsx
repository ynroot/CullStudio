import React, { useState } from "react";
import { CheckCircle2, Copy, Download, ExternalLink, FileCode2, FolderInput, FolderOpen, X } from "lucide-react";
import { api } from "../api/client";
import { AlbumSummary, isRejectedPhoto, Photo } from "../types/cull";
import { useI18n } from "../i18n";
import { loadAppPreferences } from "./PreferencesModal";

type ExportScope =
  | "current"
  | "keepers"
  | "picks"
  | "rejected"
  | "manual_rejected"
  | "duplicates"
  | "rated"
  | "all";

// Structured backend warning ({code, path/detail/count}) rendered in
// the UI language; plain strings from older backends render as-is.
type ExportWarning =
  | string
  | { code: string; path?: string; detail?: string; count?: number };

const MAX_VISIBLE_WARNINGS = 20;

interface ExportModalProps {
  album: AlbumSummary;
  photos: Photo[];
  filteredPhotos: Photo[];
  hasActiveFilters: boolean;
  onClose: () => void;
  onExportComplete: () => Promise<void>;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  album,
  photos,
  filteredPhotos,
  hasActiveFilters,
  onClose,
  onExportComplete,
}) => {
  const { t } = useI18n();
  const renderWarning = (warning: ExportWarning): string => {
    if (typeof warning === "string") return warning;
    switch (warning.code) {
      case "xmp_missing_non_target":
        return t(
          "XMP não escrito para fotografia fora da seleção (ficheiro em falta): {path}",
          { path: warning.path ?? "" }
        );
      case "xmp_invalid_non_target":
        return t(
          "XMP não escrito para fotografia fora da seleção (XMP inválido): {path}",
          { path: warning.path ?? "" }
        );
      case "xmp_unreadable_non_target":
        return t(
          "XMP não escrito para fotografia fora da seleção (XMP ilegível): {path}",
          { path: warning.path ?? "" }
        );
      case "xmp_conflict_non_target":
        return t(
          "XMP mantido da fotografia selecionada; ignorado conflito fora da seleção: {path}",
          { path: warning.path ?? "" }
        );
      case "xmp_write_failed_non_target":
        return t(
          "XMP não escrito para fotografia fora da seleção (falha ao gravar): {path}",
          { path: warning.path ?? "" }
        );
      case "remove_source_failed":
        return t("Não foi possível remover a origem {path}: {detail}", {
          path: warning.path ?? "",
          detail: warning.detail ?? "",
        });
      default:
        return warning.detail ?? warning.path ?? warning.code;
    }
  };
  const preferences = loadAppPreferences();
  const [mode, setMode] = useState<"xmp_sidecar" | "copy_selected" | "move_selected">("xmp_sidecar");
  // If the user filtered on the left (status, Pick, stars, scene...),
  // export exactly that selection by default.
  const [filterScope, setFilterScope] = useState<ExportScope>(
    hasActiveFilters ? "current" : "keepers"
  );
  const scopeIds: Record<ExportScope, number[]> = {
    current: filteredPhotos.map((p) => p.id),
    keepers: photos
      .filter((p) => p.user_flag === "pick" || (p.ai_status === "selected" && p.user_flag !== "reject"))
      .map((p) => p.id),
    picks: photos.filter((p) => p.user_flag === "pick").map((p) => p.id),
    rejected: photos.filter((p) => isRejectedPhoto(p)).map((p) => p.id),
    manual_rejected: photos.filter((p) => p.user_flag === "reject").map((p) => p.id),
    duplicates: photos.filter((p) => p.ai_status === "duplicate").map((p) => p.id),
    rated: photos.filter((p) => p.rating >= 1).map((p) => p.id),
    all: photos.map((p) => p.id),
  };
  const scopeOptions: { id: ExportScope; label: string }[] = [
    { id: "current", label: "Seleção atual (filtros da esquerda) ({count} fotos)" },
    { id: "keepers", label: "Selecionadas IA + Picks Manuais ({count} fotos)" },
    { id: "picks", label: "Apenas Picks manuais ({count} fotos)" },
    { id: "rejected", label: "Todas as rejeitadas ({count} fotos)" },
    { id: "manual_rejected", label: "Apenas rejeitadas manualmente ({count} fotos)" },
    { id: "duplicates", label: "Apenas duplicados ({count} fotos)" },
    { id: "rated", label: "Apenas fotos com ≥ 1 Estrela ({count} fotos)" },
    { id: "all", label: "Todas as fotos do álbum ({count} fotos)" },
  ];
  const [destFolder, setDestFolder] = useState("");
  const [preserveFolderStructure, setPreserveFolderStructure] = useState(preferences.preserveFolderStructure);
  const [includePairedRaw, setIncludePairedRaw] = useState(preferences.includePairedRaw);
  const [writeXmpForAll, setWriteXmpForAll] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    selected_count: number;
    xmp_written: number;
    files_transferred: number;
    exported_paths: string[];
    warnings: ExportWarning[];
  } | null>(null);

  const pickDest = async () => {
    if (window.cullAPI?.selectFolder) {
      const p = await window.cullAPI.selectFolder(t("Escolher Pasta de Destino"));
      if (p) setDestFolder(p);
    }
  };

  const handleExport = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await api.exportAlbum(album.id, {
        mode,
        destination_folder: mode === "xmp_sidecar" ? undefined : destFolder.trim(),
        preserve_folder_structure: mode !== "xmp_sidecar" && preserveFolderStructure,
        include_paired_raw: includePairedRaw,
        // Keepers/rated/all are computed by the backend (no ID list to
        // send, so huge albums work); the other scopes send exact IDs.
        filter_scope:
          filterScope === "keepers"
            ? "selected_or_picked"
            : filterScope === "rated"
              ? "rating_gte_1"
              : filterScope === "all"
                ? "all"
                : "custom_ids",
        photo_ids:
          filterScope === "keepers" || filterScope === "rated" || filterScope === "all"
            ? undefined
            : scopeIds[filterScope],
        write_xmp_for_all: writeXmpForAll,
      });
      setResult(res);
      if (res.mode === "move_selected") {
        try {
          await onExportComplete();
        } catch {
          setError(t("A exportação terminou, mas não foi possível atualizar a vista do álbum."));
        }
      }
    } catch (err) {
      setError(err instanceof Error ? t(err.message) : t("Erro ao exportar."));
    } finally {
      setRunning(false);
    }
  };

  const openInApp = async (appName: string) => {
    if (!result || result.exported_paths.length === 0) return;
    await window.cullAPI?.openInExternalApp(appName, result.exported_paths);
  };

  const preferredExternalApp = preferences.externalApp;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-xl rounded-2xl border border-zinc-800 bg-[#141720] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800">
          <div className="flex items-center gap-2">
            <Download className="w-5 h-5 text-emerald-400" />
            <h2 className="text-base font-semibold text-zinc-100">
              {t("Exportar Culling & Metadados XMP")}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 text-sm">
          <div>
            <label className="block text-[11px] uppercase tracking-wider text-zinc-400 mb-2">
              {t("Ação de Exportação")}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                {
                  id: "xmp_sidecar" as const,
                  title: "Gravar XMP",
                  desc: "Para Lightroom / Capture One na pasta original",
                  icon: FileCode2,
                },
                {
                  id: "copy_selected" as const,
                  title: "Copiar Selecionadas",
                  desc: "Copia as fotos escolhidas + XMP para nova pasta",
                  icon: Copy,
                },
                {
                  id: "move_selected" as const,
                  title: "Mover Selecionadas",
                  desc: "Move as fotos escolhidas + XMP para pasta final",
                  icon: FolderInput,
                },
              ].map((opt) => {
                const Icon = opt.icon;
                const active = mode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMode(opt.id)}
                    className={`text-left rounded-xl p-3 border transition ${
                      active
                        ? "border-emerald-500 bg-emerald-500/10"
                        : "border-zinc-800 bg-[#0d0f14] hover:border-zinc-700"
                    }`}
                  >
                    <Icon className="w-4 h-4 text-emerald-400 mb-1.5" />
                    <div className="text-xs font-semibold text-zinc-100">{t(opt.title)}</div>
                    <div className="text-[11px] text-zinc-400 mt-0.5 leading-snug">{t(opt.desc)}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {mode !== "xmp_sidecar" && (
            <div>
              <label className="block text-[11px] uppercase tracking-wider text-zinc-400 mb-1.5">
                {t("Pasta de Destino")}
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={destFolder}
                  onChange={(e) => setDestFolder(e.target.value)}
                  placeholder={t("Caminho da pasta de destino")}
                  className="flex-1 rounded-xl border border-zinc-700 bg-[#0d0f14] px-3 py-2 text-xs text-zinc-100"
                />
                {window.cullAPI?.isElectron && (
                  <button
                    type="button"
                    onClick={pickDest}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 px-3 py-2 text-xs font-medium text-zinc-100"
                  >
                    <FolderOpen className="w-4 h-4 text-emerald-400" />
                    {t("Procurar")}
                  </button>
                )}
              </div>
            </div>
          )}

          {mode !== "xmp_sidecar" && (
            <label className="flex items-start gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={preserveFolderStructure}
                onChange={(e) => setPreserveFolderStructure(e.target.checked)}
                className="mt-0.5 rounded border-zinc-700 bg-zinc-900 text-emerald-500"
              />
              <span>
                <span className="block font-medium text-zinc-200">
                  {t("Preservar estrutura de subpastas da origem")}
                </span>
                <span className="mt-0.5 block text-[11px] text-zinc-400">
                  {t("Mantém no destino os caminhos relativos à pasta de origem; desativado, exporta tudo numa só pasta.")}
                </span>
              </span>
            </label>
          )}

          <div>
            <label className="block text-[11px] uppercase tracking-wider text-zinc-400 mb-1.5">
              {t("Quais fotos incluir?")}
            </label>
            <select
              value={filterScope}
              onChange={(e) => setFilterScope(e.target.value as ExportScope)}
              className="w-full rounded-xl border border-zinc-700 bg-[#0d0f14] px-3 py-2 text-xs text-zinc-100"
            >
              {scopeOptions.map((opt) => (
                <option key={opt.id} value={opt.id} disabled={scopeIds[opt.id].length === 0}>
                  {t(opt.label, { count: scopeIds[opt.id].length })}
                </option>
              ))}
            </select>
            {scopeIds[filterScope].length === 0 && (
              <p className="mt-1.5 text-[11px] text-amber-400">
                {t("Nenhuma foto nesta seleção.")}
              </p>
            )}
          </div>

          <div className="space-y-2 text-xs text-zinc-300">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={writeXmpForAll}
                onChange={(e) => setWriteXmpForAll(e.target.checked)}
                className="rounded border-zinc-700 bg-zinc-900 text-emerald-500"
              />
              {t("Gravar etiquetas XMP para todo o álbum (Verde = Selecionada, Amarelo = Duplicado, Vermelho = Rejeitada)")}
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includePairedRaw}
                onChange={(e) => setIncludePairedRaw(e.target.checked)}
                className="rounded border-zinc-700 bg-zinc-900 text-emerald-500"
              />
              {t("Incluir ficheiros RAW emparelhados (RAW+JPEG)")}
            </label>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          {result && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-2.5 text-xs">
              <div className="flex items-center gap-2 font-semibold text-emerald-300">
                <CheckCircle2 className="w-4 h-4" />
                {t("Exportação concluída com sucesso!")}
              </div>
              <div className="text-zinc-200">
                {t("{selected} selecionadas · {xmp} sidecars .xmp gravados", {
                  selected: result.selected_count,
                  xmp: result.xmp_written,
                })}
                {result.files_transferred > 0 &&
                  ` · ${t("{count} ficheiros transferidos", { count: result.files_transferred })}`}
              </div>
              {result.warnings.length > 0 && (() => {
                const truncated = result.warnings.find(
                  (w): w is Exclude<ExportWarning, string> =>
                    typeof w !== "string" && w.code === "warnings_truncated"
                );
                const listed = result.warnings.filter((w) => w !== truncated);
                const visible = listed.slice(0, MAX_VISIBLE_WARNINGS);
                const moreCount =
                  listed.length - visible.length + (truncated?.count ?? 0);
                return (
                  <div className="max-h-40 overflow-y-auto pr-1">
                    <ul className="list-inside list-disc space-y-1 text-amber-300">
                      {visible.map((warning, index) => (
                        <li
                          key={`${index}-${
                            typeof warning === "string"
                              ? warning
                              : `${warning.code}-${warning.path ?? ""}`
                          }`}
                          className="break-all"
                        >
                          {renderWarning(warning)}
                        </li>
                      ))}
                      {moreCount > 0 && (
                        <li>{t("e mais {count} avisos", { count: moreCount })}</li>
                      )}
                    </ul>
                  </div>
                );
              })()}
              {window.cullAPI?.isElectron && result.exported_paths.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    onClick={() => openInApp("Adobe Lightroom Classic")}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] text-zinc-100 ${
                      preferredExternalApp === "Adobe Lightroom Classic"
                        ? "border border-emerald-500/50 bg-emerald-500/10"
                        : "bg-zinc-800 hover:bg-zinc-700"
                    }`}
                  >
                    <ExternalLink className="w-3 h-3 text-sky-400" />
                    {t("Abrir no Lightroom Classic")}
                  </button>
                  <button
                    onClick={() => openInApp("Capture One")}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] text-zinc-100 ${
                      preferredExternalApp === "Capture One"
                        ? "border border-emerald-500/50 bg-emerald-500/10"
                        : "bg-zinc-800 hover:bg-zinc-700"
                    }`}
                  >
                    <ExternalLink className="w-3 h-3 text-amber-400" />
                    {t("Abrir no Capture One")}
                  </button>
                  <button
                    onClick={() =>
                      window.cullAPI?.revealInFinder(destFolder || result.exported_paths[0])
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 px-2.5 py-1.5 text-[11px] text-zinc-100"
                  >
                    <FolderOpen className="w-3 h-3 text-emerald-400" />
                    {t("Abrir no Finder")}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-zinc-800 bg-[#11141c]">
          <button
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-xs font-medium text-zinc-400 hover:text-zinc-200"
          >
            {t("Fechar")}
          </button>
          <button
            onClick={handleExport}
            disabled={running || scopeIds[filterScope].length === 0}
            className="rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 px-5 py-2 text-xs font-semibold text-zinc-950 transition"
          >
            {running ? t("A exportar...") : t("Executar Exportação")}
          </button>
        </div>
      </div>
    </div>
  );
};
