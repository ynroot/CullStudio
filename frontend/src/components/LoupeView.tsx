import React, { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Eye, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { resolveMediaUrl } from "../api/client";
import { getStatusLabel, Photo, STATUS_META } from "../types/cull";
import { useI18n } from "../i18n";

interface LoupeViewProps {
  photo: Photo | null;
  apiBase: string;
  eyeZoomActive: boolean;
  onToggleEyeZoom: () => void;
  onPrev: () => void;
  onNext: () => void;
}

export const LoupeView: React.FC<LoupeViewProps> = ({
  photo,
  apiBase,
  eyeZoomActive,
  onToggleEyeZoom,
  onPrev,
  onNext,
}) => {
  const { t } = useI18n();
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  useEffect(() => {
    if (!photo) return;
    if (eyeZoomActive && photo.faces.length > 0) {
      const [x0, y0, x1, y1] = photo.faces[0].bbox_norm;
      const cx = (x0 + x1) * 0.5;
      const cy = y0 + (y1 - y0) * 0.36; // Eye height inside face bbox
      const targetZoom = 2.6;
      setZoom(targetZoom);
      setPan({
        x: (0.5 - cx) * 480 * targetZoom,
        y: (0.5 - cy) * 340 * targetZoom,
      });
    } else {
      setZoom(eyeZoomActive ? 2.2 : 1);
      setPan({ x: 0, y: 0 });
    }
  }, [photo?.id, eyeZoomActive]);

  if (!photo) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-zinc-500">
        {t("Seleciona uma fotografia para abrir na Lupa.")}
      </div>
    );
  }

  const src = resolveMediaUrl(photo.preview_url || photo.thumb_url, apiBase);
  const meta = STATUS_META[photo.ai_status] || STATUS_META.pending;

  return (
    <div className="relative flex-1 flex flex-col bg-[#080a0e] overflow-hidden select-none">
      {/* Top HUD */}
      <div className="flex items-center justify-between px-4 py-2 bg-[#0d1017]/90 border-b border-zinc-800/80 text-xs">
        <div className="flex items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-semibold border ${meta.bg} ${meta.color} ${meta.border}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
            {t(getStatusLabel(photo.ai_status, photo.analyzed))}
          </span>
          <span className="font-medium text-zinc-200">{photo.file_name}</span>
          <span className="text-zinc-500">
            {photo.focal_length ? `${photo.focal_length}mm · ` : ""}
            {photo.aperture ? `f/${photo.aperture} · ` : ""}
            {photo.shutter_speed ? `${photo.shutter_speed} · ` : ""}
            {photo.iso ? `ISO ${photo.iso}` : ""}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={onToggleEyeZoom}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 border transition ${
              eyeZoomActive
                ? "border-emerald-500 bg-emerald-500/20 text-emerald-300"
                : "border-zinc-700 bg-zinc-800/80 text-zinc-300 hover:text-white"
            }`}
            title={t("Zoom nos olhos / 100% (Z)")}
          >
            <Eye className="w-3.5 h-3.5" />
            {t("Zoom Olhos (Z)")}
          </button>
          <button
            onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
            className="p-1.5 rounded-lg bg-zinc-800/80 text-zinc-300 hover:text-white"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="w-12 text-center font-mono text-zinc-300">{Math.round(zoom * 100)}%</span>
          <button
            onClick={() => setZoom((z) => Math.min(4, Number((z + 0.5).toFixed(1))))}
            className="p-1.5 rounded-lg bg-zinc-800/80 text-zinc-300 hover:text-white"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className="p-1.5 rounded-lg bg-zinc-800/80 text-zinc-300 hover:text-white"
            title={t("Repor zoom")}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main Viewport */}
      <div
        className={`relative flex-1 flex items-center justify-center overflow-hidden ${
          zoom > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in"
        }`}
        onWheel={(e) => {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.25 : -0.25;
          setZoom((z) => Math.max(1, Math.min(4.5, Number((z + delta).toFixed(2)))));
        }}
        onMouseDown={(e) => {
          if (zoom <= 1) return;
          setDragging(true);
          setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
        }}
        onMouseMove={(e) => {
          if (!dragging) return;
          setPan({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
        }}
        onMouseUp={() => setDragging(false)}
        onMouseLeave={() => setDragging(false)}
        onDoubleClick={() => {
          if (zoom > 1) {
            setZoom(1);
            setPan({ x: 0, y: 0 });
          } else {
            onToggleEyeZoom();
          }
        }}
      >
        {src && (
          <img
            src={src}
            alt={photo.file_name}
            draggable={false}
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transition: dragging ? "none" : "transform 160ms ease-out",
            }}
            className="max-h-full max-w-full object-contain pointer-events-none"
          />
        )}

        {/* Navigation overlays */}
        <button
          onClick={onPrev}
          className="absolute left-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/50 hover:bg-black/80 text-zinc-200 border border-zinc-700/70 backdrop-blur-md transition"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <button
          onClick={onNext}
          className="absolute right-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/50 hover:bg-black/80 text-zinc-200 border border-zinc-700/70 backdrop-blur-md transition"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
};
