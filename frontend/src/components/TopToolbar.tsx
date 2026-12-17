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
    <header className="drag-region relative z-20 flex items-center justify-between gap-4 px-4 pt-3 pb-2.5 border-b border-zinc-800/90 bg-[#12151e]">
      {/* Left: Back + Album title */}
      <div className="no-drag flex items-center gap-3 pl-16 min-w-0">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-800 transition"
        >
          <ArrowLeft className="w-4 h-4" />
          {t("Álbuns")}
        </button>
        <div className="h-4 w-px bg-zinc-800" />
        <div className="min-w-0">
          <div className="text-sm font-semibold text-zinc-100 truncate max-w-[240px]">
            {album.name}
          </div>
          <div className="text-[11px] text-zinc-500">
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
      <div className="no-drag flex items-center gap-1 rounded-xl bg-[#0b0d12] p-1 border border-zinc-800">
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
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                active
                  ? "bg-zinc-800 text-white shadow"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
              title={`${t(item.label)} (${item.keyHint})`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t(item.label)}
            </button>
          );
        })}
      </div>

      {/* Right: Stack toggle, size, shortcuts, AI Settings, Export */}
      <div className="no-drag flex items-center gap-2">
        <LanguageSelect />
        {viewMode === "grid" && (
          <>
            <button
              onClick={onToggleCollapseStacks}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                collapseStacks
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                  : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
              }`}
              title={t("Agrupar/Desagrupar Stacks de Duplicados")}
            >
              <Layers className="w-3.5 h-3.5" />
              {collapseStacks ? t("Stacks Agrupados") : t("Tudo Expandido")}
            </button>
            <input
              type="range"
              min={150}
              max={340}
              value={thumbSize}
              onChange={(e) => onChangeThumbSize(Number(e.target.value))}
              className="w-20 accent-emerald-500 cursor-pointer"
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
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-800/80 hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed px-3 py-1.5 text-xs font-medium text-zinc-100 transition"
          title={t("Reanalisar todas as fotografias do álbum")}
        >
          <RotateCcw
            className={`w-3.5 h-3.5 text-sky-400 ${isReanalyzing ? "animate-spin" : ""}`}
          />
          {isReanalyzing ? t("A reanalisar...") : t("Reanalisar")}
        </button>

        <button
          onClick={onOpenSettings}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-800/80 hover:bg-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-100 transition"
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" />
          {t("Regras IA")}
        </button>

        <button
          onClick={onRemoveFiltered}
          disabled={!canRemoveFiltered || filteredPhotoCount === 0 || isWorking}
          title={t(
            canRemoveFiltered
              ? "Remover fotografias correspondentes aos filtros atuais do álbum"
              : "Aplica um filtro antes de remover fotografias"
          )}
          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Trash2 className="w-3.5 h-3.5" />
          {t("Remover ({count})", { count: filteredPhotoCount })}
        </button>

        <button
          onClick={onOpenExport}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition shadow-md shadow-emerald-500/15"
        >
          <Download className="w-3.5 h-3.5" />
          {t("Exportar / XMP")}
        </button>
      </div>
    </header>
  );
};
