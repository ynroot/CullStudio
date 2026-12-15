import React, { useState } from "react";
import { Check, Crown, Link2, RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";
import { resolveMediaUrl } from "../api/client";
import { Photo, STATUS_META, UserFlag } from "../types/cull";
import { useI18n } from "../i18n";

interface CompareViewProps {
  candidates: Photo[];
  apiBase: string;
  selectedId: number | null;
  onSelectPhoto: (photoId: number) => void;
  onSetFlag: (photoId: number, flag: UserFlag) => void;
  onRemoveCandidate: (photoId: number) => void;
}

export const CompareView: React.FC<CompareViewProps> = ({
  candidates,
  apiBase,
  selectedId,
  onSelectPhoto,
  onSetFlag,
  onRemoveCandidate,
}) => {
  const { t } = useI18n();
  const [syncZoom, setSyncZoom] = useState(1);
  const [syncPan, setSyncPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  if (candidates.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-zinc-500">
        {t("Seleciona um stack ou 2–10 fotos para comparar lado a lado.")}
      </div>
    );
  }

  const bestScore = Math.max(...candidates.map((c) => c.overall_score));

  const manyCandidates = candidates.length > 4;
  const colsClass =
    candidates.length <= 2
      ? "grid-cols-2"
      : candidates.length === 3
      ? "grid-cols-3"
      : manyCandidates
      ? ""
      : "grid-cols-2 grid-rows-2";

  return (
    <div className="flex-1 flex flex-col bg-[#080a0e] overflow-hidden select-none">
      {/* Sync Controls Header */}
      <div className="flex items-center justify-between px-4 py-2 bg-[#0d1017] border-b border-zinc-800/80 text-xs">
        <div className="flex items-center gap-2 text-zinc-300">
          <Link2 className="w-3.5 h-3.5 text-emerald-400" />
          <span className="font-medium">
            {t("Comparação Sincronizada ({count} fotos)", { count: candidates.length })}
          </span>
          <span className="text-zinc-500">
            {t("· Arrasta qualquer painel para mover todas em simultâneo")}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setSyncZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
            className="p-1.5 rounded-lg bg-zinc-800 text-zinc-300 hover:text-white"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="w-12 text-center font-mono text-zinc-300">
            {Math.round(syncZoom * 100)}%
          </span>
          <button
            onClick={() => setSyncZoom((z) => Math.min(4, Number((z + 0.5).toFixed(1))))}
            className="p-1.5 rounded-lg bg-zinc-800 text-zinc-300 hover:text-white"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => {
              setSyncZoom(1);
              setSyncPan({ x: 0, y: 0 });
            }}
            className="p-1.5 rounded-lg bg-zinc-800 text-zinc-300 hover:text-white"
            title={t("Repor zoom sincronizado")}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Synced Panes */}
      <div
        className={`flex-1 grid ${colsClass} gap-2 p-2 overflow-hidden`}
        onWheel={(e) => {
          if (manyCandidates && !e.ctrlKey && !e.metaKey) return;
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.25 : -0.25;
          setSyncZoom((z) => Math.max(1, Math.min(4.5, Number((z + delta).toFixed(2)))));
        }}
        style={
          manyCandidates
            ? {
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))",
                gridAutoRows: "minmax(240px, 38vh)",
                minHeight: 0,
                overflowY: "auto",
              }
            : undefined
        }
        onMouseDown={(e) => {
          if (syncZoom <= 1) return;
          setDragging(true);
          setDragStart({ x: e.clientX - syncPan.x, y: e.clientY - syncPan.y });
        }}
        onMouseMove={(e) => {
          if (!dragging) return;
          setSyncPan({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
        }}
        onMouseUp={() => setDragging(false)}
        onMouseLeave={() => setDragging(false)}
      >
        {candidates.map((photo) => {
          const isWinner = photo.overall_score === bestScore && photo.analyzed;
          const isActive = photo.id === selectedId;
          const meta = STATUS_META[photo.ai_status] || STATUS_META.pending;
          const src = resolveMediaUrl(photo.preview_url || photo.thumb_url, apiBase);

          return (
            <div
              key={photo.id}
              onClick={() => onSelectPhoto(photo.id)}
              className={`relative rounded-xl overflow-hidden bg-[#10131b] border-2 flex flex-col ${
                isActive
                  ? "border-emerald-400"
                  : isWinner
                  ? "border-emerald-500/40"
                  : "border-zinc-800"
              }`}
            >
              {/* Header */}
              <div className="flex items-center justify-between px-3 py-1.5 bg-[#151924] border-b border-zinc-800/80 text-[11px] z-10">
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dot}`} />
                  <span className="font-medium text-zinc-200 truncate">{photo.file_name}</span>
                  {isWinner && (
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 text-emerald-300 px-1.5 py-0.5 text-[10px] font-semibold">
                      <Crown className="w-3 h-3" />
                      {t("Top IA")}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="font-mono text-zinc-300">
                    {t("Score")} {Math.round(photo.overall_score)} · {t("Foco")}{" "}
                    {Math.round(
                      photo.face_count > 0 ? photo.eye_sharpness : photo.subject_sharpness
                    )}
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onSetFlag(photo.id, photo.user_flag === "pick" ? "none" : "pick");
                    }}
                    className={`p-1 rounded ${
                      photo.user_flag === "pick"
                        ? "bg-emerald-500 text-zinc-950"
                        : "bg-zinc-800 text-zinc-300 hover:bg-emerald-500 hover:text-zinc-950"
                    }`}
                    title={t("Eleger (Pick)")}
                  >
                    <Check className="w-3 h-3" />
                  </button>
                  {candidates.length > 2 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveCandidate(photo.id);
                      }}
                      className="p-1 rounded bg-zinc-800 text-zinc-400 hover:text-white"
                      title={t("Remover da comparação")}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              {/* Synced image container */}
              <div className="relative flex-1 flex items-center justify-center overflow-hidden bg-black">
                {src && (
                  <img
                    src={src}
                    alt={photo.file_name}
                    draggable={false}
                    style={{
                      transform: `translate(${syncPan.x}px, ${syncPan.y}px) scale(${syncZoom})`,
                      transition: dragging ? "none" : "transform 140ms ease-out",
                    }}
                    className="max-h-full max-w-full object-contain pointer-events-none"
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
