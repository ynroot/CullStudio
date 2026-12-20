import React, { useEffect, useState } from "react";
import { ChevronLeft, FolderOpen, FolderTree, Images, Loader2, Sparkles, Sliders, X } from "lucide-react";
import { api } from "../api/client";
import {
  AGGRESSIVENESS_PRESETS,
  Aggressiveness,
  CullingMode,
  CullingSettings,
  DEFAULT_SETTINGS,
  FolderBrowseResult,
  FolderInspection,
  SessionProfile,
} from "../types/cull";
import { useI18n } from "../i18n";
import { loadAppPreferences } from "./PreferencesModal";

interface ImportModalProps {
  initialFolder?: string;
  initialSelectedFiles?: string[];
  onClose: () => void;
  onSubmit: (payload: {
    name: string;
    folder_path: string;
    include_subfolders: boolean;
    selected_files?: string[];
    settings: CullingSettings;
  }) => Promise<void>;
}

const MODE_OPTIONS: { id: CullingMode; title: string; desc: string }[] = [
  {
    id: "automated",
    title: "Automated AI Culling",
    desc: "A IA analisa, agrupa duplicados e seleciona automaticamente as melhores fotos.",
  },
  {
    id: "ai_assisted",
    title: "AI-Assisted Culling",
    desc: "Agrupa duplicados e mostra scores/alertas da IA para tu decidires rápido.",
  },
  {
    id: "manual",
    title: "Manual Culling",
    desc: "Importação rápida para triagem manual com atalhos de teclado.",
  },
];

const PROFILE_OPTIONS: { id: SessionProfile; label: string; hint: string }[] = [
  { id: "auto", label: "Automático (Deteção de Cena)", hint: "Adapta critérios foto a foto" },
  { id: "portrait", label: "Portrait / Retrato", hint: "Prioridade máxima a olhos e expressão" },
  { id: "wedding_event", label: "Casamento / Eventos", hint: "Consenso de grupo + momentos" },
  { id: "landscape", label: "Landscape / Arquitetura", hint: "Nitidez global + gama dinâmica" },
  { id: "sports_action", label: "Desporto / Ação", hint: "Foco no sujeito + rajadas longas" },
  { id: "product", label: "Produto / Detalhes", hint: "Foco no plano principal + exposição" },
];

export const ImportModal: React.FC<ImportModalProps> = ({
  initialFolder = "",
  initialSelectedFiles = [],
  onClose,
  onSubmit,
}) => {
  const { t } = useI18n();
  const [folderPath, setFolderPath] = useState(initialFolder);
  const [selectedFiles, setSelectedFiles] = useState(initialSelectedFiles);
  const [albumName, setAlbumName] = useState("");
  const preferences = loadAppPreferences();
  const [includeSubfolders, setIncludeSubfolders] = useState(preferences.includeSubfolders);
  const [settings, setSettings] = useState<CullingSettings>({
    ...DEFAULT_SETTINGS,
    ...preferences.defaultCulling,
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inspection, setInspection] = useState<FolderInspection | null>(null);
  const [inspectionLoading, setInspectionLoading] = useState(false);
  const [inspectionError, setInspectionError] = useState<string | null>(null);
  const [folderBrowse, setFolderBrowse] = useState(false);
  const [browsePath, setBrowsePath] = useState(initialFolder);
  const [browseResult, setBrowseResult] = useState<FolderBrowseResult | null>(null);
  const [browseLoading, setBrowseLoading] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);

  const setSelection = (folder: string, files: string[] = []) => {
    setFolderPath(folder);
    setSelectedFiles(files);
    setError(null);
    if (!albumName) {
      const base = folder.split("/").filter(Boolean).pop() ?? "";
      if (base) setAlbumName(base);
    }
  };

  const handleBrowse = async () => {
    if (window.cullAPI?.selectFolder) {
      try {
        const picked = await window.cullAPI.selectFolder(t("Escolher Pasta de Fotografias"));
        if (picked) setSelection(picked);
      } catch (err) {
        setError(err instanceof Error ? t(err.message) : t("Não foi possível escolher a pasta."));
      }
    }
  };

  const handleSelectPhotos = async () => {
    if (!window.cullAPI?.selectPhotos || !window.cullAPI.resolvePaths) return;
    try {
      const paths = await window.cullAPI.selectPhotos(t("Selecionar Fotografias"));
      if (!paths?.length) return;
      const resolved = await window.cullAPI.resolvePaths(paths);
      if (!resolved) {
        setError(t("Não foi possível resolver os caminhos das fotografias selecionadas."));
        return;
      }
      setSelection(
        resolved.folderPath,
        resolved.isFileSelection ? resolved.selectedFiles : []
      );
    } catch (err) {
      setError(err instanceof Error ? t(err.message) : t("Não foi possível selecionar fotografias."));
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    if (!window.cullAPI?.isElectron || !window.cullAPI.resolvePaths) {
      setError(t("Arrastar ficheiros está disponível na aplicação de computador."));
      return;
    }
    const paths = Array.from(e.dataTransfer.files)
      .map((file) => window.cullAPI?.getPathForFile(file) ?? "")
      .filter(Boolean);
    try {
      const resolved = await window.cullAPI.resolvePaths(paths);
      if (!resolved) {
        setError(t("Não foi possível obter o caminho dos itens arrastados."));
        return;
      }
      setSelection(
        resolved.folderPath,
        resolved.isFileSelection ? resolved.selectedFiles : []
      );
    } catch (err) {
      setError(err instanceof Error ? t(err.message) : t("Não foi possível ler os itens arrastados."));
    }
  };

  useEffect(() => {
    if (!folderPath.trim()) {
      setInspection(null);
      setInspectionLoading(false);
      return;
    }
    let active = true;
    setInspectionLoading(true);
    setInspectionError(null);
    const timer = window.setTimeout(() => {
      api.inspectFolder({
        folder_path: folderPath.trim(),
        include_subfolders: includeSubfolders,
        selected_files: selectedFiles.length ? selectedFiles : undefined,
      }).then((result) => {
        if (active) setInspection(result);
      }).catch((err: unknown) => {
        if (active) {
          setInspection(null);
          setInspectionError(err instanceof Error ? t(err.message) : t("Não foi possível analisar a pasta."));
        }
      }).finally(() => {
        if (active) setInspectionLoading(false);
      });
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [folderPath, includeSubfolders, selectedFiles]);

  useEffect(() => {
    if (!folderBrowse) return;
    let active = true;
    setBrowseLoading(true);
    setBrowseError(null);
    api.browseFolders(browsePath).then((result) => {
      if (active) {
        setBrowseResult(result);
        setBrowsePath(result.current_path);
      }
    }).catch((err: unknown) => {
      if (active) setBrowseError(err instanceof Error ? t(err.message) : t("Não foi possível explorar pastas."));
    }).finally(() => {
      if (active) setBrowseLoading(false);
    });
    return () => {
      active = false;
    };
  }, [folderBrowse, browsePath]);

  const applyAggressiveness = (agg: Aggressiveness) => {
    setSettings((prev) => ({
      ...prev,
      aggressiveness: agg,
      ...AGGRESSIVENESS_PRESETS[agg],
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderPath.trim()) {
      setError(t("Seleciona ou escreve o caminho da pasta com fotografias."));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        name: albumName.trim(),
        folder_path: folderPath.trim(),
        include_subfolders: includeSubfolders,
        selected_files: selectedFiles.length ? selectedFiles : undefined,
        settings,
      });
    } catch (err) {
      setError(err instanceof Error ? t(err.message) : t("Erro ao criar álbum."));
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-zinc-800 bg-[#141720] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800/80">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-emerald-400" />
            <h2 className="text-lg font-semibold text-zinc-100">{t("Novo Álbum de Culling")}</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDrop}
          className="p-6 space-y-5 max-h-[82vh] overflow-y-auto"
        >
          <div>
            <label className="block text-xs font-medium uppercase tracking-wider text-zinc-400 mb-1.5">
              {t("Pasta ou fotografias (RAW / JPEG / HEIC)")}
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={folderPath}
                onChange={(e) => {
                  setFolderPath(e.target.value);
                  setSelectedFiles([]);
                }}
                placeholder={t("Caminho para a pasta de fotografias")}
                className="flex-1 rounded-xl border border-zinc-700/80 bg-[#0d0f14] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
              />
              {window.cullAPI?.isElectron && (
                <>
                  <button
                    type="button"
                    onClick={handleBrowse}
                    className="inline-flex items-center gap-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 px-3 py-2.5 text-sm font-medium text-zinc-100 transition"
                  >
                    <FolderOpen className="w-4 h-4 text-emerald-400" />
                    {t("Pasta")}
                  </button>
                  <button
                    type="button"
                    onClick={handleSelectPhotos}
                    className="inline-flex items-center gap-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 px-3 py-2.5 text-sm font-medium text-zinc-100 transition"
                  >
                    <Images className="w-4 h-4 text-emerald-400" />
                    {t("Fotos")}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setBrowsePath(folderPath);
                  setFolderBrowse((open) => !open);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 px-3 py-2.5 text-sm font-medium text-zinc-100 transition"
              >
                <FolderTree className="w-4 h-4 text-emerald-400" />
                {t("Explorar")}
              </button>
            </div>
            {selectedFiles.length > 0 && (
              <p className="mt-1.5 text-xs text-emerald-300">
                {t("Selecionado(s) ficheiro(s): {count}", { count: selectedFiles.length })}
              </p>
            )}
            {(inspectionLoading || inspection) && (
              <div className="mt-2 text-xs">
                {inspectionLoading ? (
                  <span className="inline-flex items-center gap-1.5 text-zinc-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> {t("A verificar caminho…")}
                  </span>
                ) : inspection ? (
                  <span className={inspection.exists && inspection.total_photos > 0 ? "text-emerald-300" : "text-amber-300"}>
                    {t(inspection.message)}
                  </span>
                ) : null}
              </div>
            )}
            {inspectionError && (
              <p className="mt-2 text-xs text-rose-300">{inspectionError}</p>
            )}
            {folderBrowse && (
              <div className="mt-3 rounded-xl border border-zinc-800 bg-[#0d0f14] p-3">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={!browseResult?.parent_path}
                    onClick={() => browseResult?.parent_path && setBrowsePath(browseResult.parent_path)}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" /> {t("Acima")}
                  </button>
                  <span className="min-w-0 flex-1 truncate text-right text-xs text-zinc-500">
                    {browseResult?.current_path ?? browsePath}
                  </span>
                </div>
                {browseError && <p className="mb-2 text-xs text-rose-300">{browseError}</p>}
                {browseLoading ? (
                  <p className="py-4 text-center text-xs text-zinc-500">{t("A carregar pastas…")}</p>
                ) : browseResult ? (
                  <div className="max-h-44 space-y-1 overflow-y-auto">
                    {browseResult.quick_roots.map((root) => (
                      <button
                        key={root.path}
                        type="button"
                        onClick={() => setBrowsePath(root.path)}
                        className="mr-1 mb-1 rounded-md bg-zinc-800 px-2 py-1 text-[11px] text-emerald-300 hover:bg-zinc-700"
                      >
                        {t(root.name)}
                      </button>
                    ))}
                    {browseResult.directories.map((directory) => (
                      <div key={directory.path} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-zinc-800/70">
                        <button
                          type="button"
                          onClick={() => setBrowsePath(directory.path)}
                          className="min-w-0 flex-1 truncate text-left text-xs text-zinc-200"
                        >
                          <FolderOpen className="mr-1.5 inline h-3.5 w-3.5 text-emerald-400" />
                          {directory.name}
                          {directory.photo_count > 0 && (
                            <span className="ml-2 text-zinc-500">
                              {t("{count} fotos", { count: directory.photo_count })}
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelection(directory.path);
                            setFolderBrowse(false);
                          }}
                          className="rounded px-2 py-1 text-[10px] text-emerald-300 hover:bg-emerald-500/10"
                        >
                          {t("Escolher")}
                        </button>
                      </div>
                    ))}
                    {browseResult.directories.length === 0 && (
                      <p className="py-3 text-center text-xs text-zinc-500">{t("Sem subpastas nesta localização.")}</p>
                    )}
                  </div>
                ) : null}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-zinc-400 mb-1.5">
                {t("Nome do Álbum")}
              </label>
              <input
                type="text"
                value={albumName}
                onChange={(e) => setAlbumName(e.target.value)}
                placeholder={t("Automático (nome da pasta)")}
                className="w-full rounded-xl border border-zinc-700/80 bg-[#0d0f14] px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium uppercase tracking-wider text-zinc-400 mb-1.5">
                {t("Perfil de Sessão (Critério IA)")}
              </label>
              <select
                value={settings.session_profile}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    session_profile: e.target.value as SessionProfile,
                  }))
                }
                className="w-full rounded-xl border border-zinc-700/80 bg-[#0d0f14] px-3 py-2 text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
              >
                {PROFILE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {t(opt.label)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium uppercase tracking-wider text-zinc-400 mb-2">
              {t("Modo de Culling")}
            </label>
            <div className="grid grid-cols-3 gap-2.5">
              {MODE_OPTIONS.map((m) => {
                const active = settings.culling_mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSettings((prev) => ({ ...prev, culling_mode: m.id }))}
                    className={`text-left rounded-xl p-3 border transition ${
                      active
                        ? "border-emerald-500 bg-emerald-500/10"
                        : "border-zinc-800 bg-[#0d0f14] hover:border-zinc-700"
                    }`}
                  >
                    <div className="text-xs font-semibold text-zinc-100">{t(m.title)}</div>
                    <div className="text-[11px] text-zinc-400 mt-1 leading-snug">{t(m.desc)}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {settings.culling_mode !== "manual" && (
            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-zinc-400 mb-2">
                <Sliders className="w-3.5 h-3.5" />
                {t("Nível de Agressividade")}
              </label>
              <div className="grid grid-cols-3 gap-2.5">
                {(
                  [
                    { id: "conservative", title: "Conservador", sub: "Mantém variações e até 2/grupo" },
                    { id: "balanced", title: "Equilibrado", sub: "Padrão recomendado (1 melhor/grupo)" },
                    { id: "aggressive", title: "Agressivo", sub: "Entrega enxuta, exige foco alto" },
                  ] as const
                ).map((lvl) => {
                  const active = settings.aggressiveness === lvl.id;
                  return (
                    <button
                      key={lvl.id}
                      type="button"
                      onClick={() => applyAggressiveness(lvl.id)}
                      className={`text-left rounded-xl p-3 border transition ${
                        active
                          ? "border-emerald-500 bg-emerald-500/10"
                          : "border-zinc-800 bg-[#0d0f14] hover:border-zinc-700"
                      }`}
                    >
                      <div className="text-xs font-semibold text-zinc-100">{t(lvl.title)}</div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">{t(lvl.sub)}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-6 pt-1">
            <label className="flex items-center gap-2 text-sm text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSubfolders}
                onChange={(e) => setIncludeSubfolders(e.target.checked)}
                className="rounded border-zinc-700 bg-zinc-900 text-emerald-500 focus:ring-emerald-500"
              />
              {t("Incluir subpastas")}
            </label>
            <label className="flex items-center gap-2 text-sm text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.group_raw_jpeg_pairs}
                onChange={(e) =>
                  setSettings((prev) => ({ ...prev, group_raw_jpeg_pairs: e.target.checked }))
                }
                className="rounded border-zinc-700 bg-zinc-900 text-emerald-500 focus:ring-emerald-500"
              />
              {t("Agrupar pares RAW + JPEG juntos")}
            </label>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-zinc-800/80">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-sm font-medium text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
            >
              {t("Cancelar")}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition shadow-lg shadow-emerald-500/20"
            >
              {submitting ? t("A iniciar...") : t("Importar e Iniciar Culling IA")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
