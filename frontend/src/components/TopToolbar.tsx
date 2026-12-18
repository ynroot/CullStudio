import React, { useState } from "react";
import {
  ArrowLeft,
  Columns2,
  Download,
  Grid2x2,
  Keyboard,
  Layers,
  Loader2,
  Maximize2,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { AlbumSummary, ViewMode } from "../types/cull";
import { LanguageSelect, useI18n } from "../i18n";

interface TopToolbarProps {
  album: AlbumSummary;
  viewMode: ViewMode;
  onChangeViewMode: (m: ViewMode) => void;
  collapseStacks: boolean;
  onToggleCollapseStacks: () => void;
  thumbSize: number;
  onChangeThumbSize: (n: number) => void;
  onBack: () => void;
  onOpenSettings: () => void;
  onOpenPreferences: () => void;
  onOpenExport: () => void;
  onReanalyze: () => void;
  isReanalyzing: boolean;
  canRemoveFiltered: boolean;
  filteredPhotoCount: number;
  onRemoveFiltered: () => void;
}

export const TopToolbar: React.FC<TopToolbarProps> = ({
  album,
  viewMode,
  onChangeViewMode,
  collapseStacks,
  onToggleCollapseStacks,
  thumbSize,
  onChangeThumbSize,
  onBack,
  onOpenSettings,
  onOpenPreferences,
  onOpenExport,
  onReanalyze,
  isReanalyzing,
  canRemoveFiltered,
  filteredPhotoCount,
  onRemoveFiltered,
}) => {
  const { t } = useI18n();
  const [showShortcuts, setShowShortcuts] = useState(false);

  const isWorking =
    isReanalyzing || album.status === "scanning" || album.status === "analyzing";
  const pct =
    album.total_photos > 0
      ? Math.round((album.analyzed_photos / album.total_photos) * 100)
      : 0;

  return (
    <header className="drag-region relative z-20 flex items-center justify-between gap-2 px-3 pt-3 pb-2.5 border-b border-zinc-800/90 bg-[#12151e]">
      {/* Left: Back + Album title */}
      <div className="no-drag flex flex-1 min-w-0 items-center gap-2 pl-16">
        <button
          onClick={onBack}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" />
          {t("Álbuns")}
        </button>
        <div className="h-4 w-px bg-zinc-800" />
        <div className="min-w-0">
          <div className="text-sm font-semibold text-zinc-100 truncate max-w-[240px]">
            {album.name}
          </div>
          <div className="max-w-[240px] truncate whitespace-nowrap text-[11px] text-zinc-500">
            {t("{selected} selecionadas · {total} fotos ·", {
              selected: album.selected_count,
              total: album.total_photos,
            })}{" "}
            <span className="uppercase">{t(album.settings.session_profile)}</span>
          </div>
        </div>
        {isWorking && (
          <div className="flex items-center gap-2 rounded-full bg-amber-500/10 border border-amber-500/30 px-3 py-1 text-xs text-amber-300">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>
              {isReanalyzing && album.status !== "analyzing"
                ? t("A reanalisar...")
                : t("IA {analyzed}/{total} ({percent}%)", {
                    analyzed: album.analyzed_photos,
                    total: album.total_photos,
                    percent: pct,
                  })}
            </span>
          </div>
        )}
      </div>

      {/* Center: View Switcher */}
      <div className="no-drag flex shrink-0 items-center gap-1 rounded-xl border border-zinc-800 bg-[#0b0d12] p-1">
        {(
          [
            { id: "grid", label: "Grelha", icon: Grid2x2, keyHint: "G" },
            { id: "loupe", label: "Lupa", icon: Maximize2, keyHint: "E" },
            { id: "compare", label: "Comparar", icon: Columns2, keyHint: "C" },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = viewMode === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onChangeViewMode(item.id)}
              aria-label={t(item.label)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium transition ${
                active
                  ? "bg-zinc-800 text-white shadow"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
              title={`${t(item.label)} (${item.keyHint})`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="max-[1600px]:hidden">{t(item.label)}</span>
            </button>
          );
        })}
      </div>

      {/* Right: Stack toggle, size, shortcuts, AI Settings, Export */}
      <div className="no-drag flex shrink-0 items-center gap-1.5">
        <LanguageSelect />
        {viewMode === "grid" && (
          <>
            <button
              onClick={onToggleCollapseStacks}
              aria-label={t(collapseStacks ? "Stacks Agrupados" : "Tudo Expandido")}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                collapseStacks
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                  : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
              }`}
              title={t("Agrupar/Desagrupar Stacks de Duplicados")}
            >
              <Layers className="w-3.5 h-3.5" />
              <span className="max-[1600px]:hidden">
                {collapseStacks ? t("Stacks Agrupados") : t("Tudo Expandido")}
              </span>
            </button>
            <input
              type="range"
              min={150}
              max={340}
              value={thumbSize}
              onChange={(e) => onChangeThumbSize(Number(e.target.value))}
              className="w-20 shrink-0 cursor-pointer accent-emerald-500 max-[1600px]:w-14"
              title={t("Tamanho das miniaturas")}
            />
          </>
        )}

        <div className="relative">
          <button
            onClick={() => setShowShortcuts((s) => !s)}
            className="p-2 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white hover:bg-zinc-800"
            title={t("Atalhos de Teclado")}
          >
            <Keyboard className="w-4 h-4" />
          </button>
          {showShortcuts && (
            <div className="absolute right-0 mt-2 w-72 rounded-xl border border-zinc-700 bg-[#151822] p-4 shadow-2xl text-xs z-50 space-y-1.5">
              <div className="font-semibold text-zinc-100 mb-2">{t("Atalhos Profissionais")}</div>
              {[
                ["← / →", "Navegar fotos"],
                ["P / X / U", "Pick / Reject / Limpar"],
                ["1 – 5 / 0", "Estrelas / Limpar"],
                ["6 / 7 / 8 / 9", "Vermelho / Amarelo / Verde / Azul"],
                ["G / E / Space", "Grelha / Lupa"],
                ["C", "Comparar lado a lado"],
                ["Z", "Zoom 100% nos Olhos (Lupa)"],
                ["S", "Expandir / Colapsar Stack"],
              ].map(([k, d]) => (
                <div key={k} className="flex items-center justify-between text-zinc-300">
                  <kbd className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] text-emerald-300">
                    {k}
                  </kbd>
                  <span className="text-zinc-400">{t(d)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <button
          onClick={onReanalyze}
          disabled={isWorking || album.total_photos === 0}
          aria-label={t(isReanalyzing ? "A reanalisar..." : "Reanalisar")}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-700/80 bg-zinc-800/80 px-2 py-1.5 text-xs font-medium text-zinc-100 transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40"
          title={t("Reanalisar todas as fotografias do álbum")}
        >
          <RotateCcw
            className={`w-3.5 h-3.5 text-sky-400 ${isReanalyzing ? "animate-spin" : ""}`}
          />
          <span className="max-[1600px]:hidden">
            {isReanalyzing ? t("A reanalisar...") : t("Reanalisar")}
          </span>
        </button>

        <button
          onClick={onOpenSettings}
          aria-label={t("Regras IA")}
          title={t("Regras IA")}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-700/80 bg-zinc-800/80 px-2 py-1.5 text-xs font-medium text-zinc-100 transition hover:bg-zinc-700"
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" />
          <span className="max-[1600px]:hidden">{t("Regras IA")}</span>
        </button>

        <button
          onClick={onOpenPreferences}
          aria-label={t("Preferências")}
          title={t("Preferências")}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-700/80 bg-zinc-800/80 px-2 py-1.5 text-xs font-medium text-zinc-100 transition hover:bg-zinc-700"
        >
          <Settings className="w-3.5 h-3.5 text-zinc-300" />
          <span className="max-[1600px]:hidden">{t("Preferências")}</span>
        </button>

        <button
          onClick={onRemoveFiltered}
          disabled={!canRemoveFiltered || filteredPhotoCount === 0 || isWorking}
          aria-label={t("Remover ({count})", { count: filteredPhotoCount })}
          title={t(
            canRemoveFiltered
              ? "Remover fotografias correspondentes aos filtros atuais do álbum"
              : "Aplica um filtro antes de remover fotografias"
          )}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span className="max-[1600px]:hidden">
            {t("Remover ({count})", { count: filteredPhotoCount })}
          </span>
          <span className="hidden text-[10px] max-[1600px]:inline">{filteredPhotoCount}</span>
        </button>

        <button
          onClick={onOpenExport}
          aria-label={t("Exportar / XMP")}
          title={t("Exportar / XMP")}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-500 px-2 py-1.5 text-xs font-semibold text-zinc-950 shadow-md shadow-emerald-500/15 transition hover:bg-emerald-400"
        >
          <Download className="w-3.5 h-3.5" />
          <span className="max-[1600px]:hidden">{t("Exportar / XMP")}</span>
        </button>
      </div>
    </header>
  );
};
