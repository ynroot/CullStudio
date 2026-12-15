import React from "react";
import {
  Camera,
  Check,
  Eye,
  EyeOff,
  FolderOpen,
  Info,
  Smile,
  Star,
  X,
} from "lucide-react";
import { resolveMediaUrl } from "../api/client";
import {
  COLOR_DOT_CLASS,
  ColorLabel,
  getStatusLabel,
  isAISuggestion,
  Photo,
  STATUS_META,
  UserFlag,
} from "../types/cull";
import { useI18n } from "../i18n";

interface InspectorPanelProps {
  photo: Photo | null;
  apiBase: string;
  onSetRating: (rating: number) => void;
  onSetColor: (color: ColorLabel) => void;
  onSetFlag: (flag: UserFlag) => void;
}

const ScoreBar: React.FC<{ label: string; value: number; accent?: string }> = ({
  label,
  value,
  accent = "bg-emerald-400",
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-zinc-400">{label}</span>
        <span className="font-mono text-zinc-200">{clamped}/100</span>
      </div>
      <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
        <div className={`h-full rounded-full ${accent}`} style={{ width: `${clamped}%` }} />
      </div>
    </div>
  );
};

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  photo,
  apiBase,
  onSetRating,
  onSetColor,
  onSetFlag,
}) => {
  const { t } = useI18n();
  if (!photo) {
    return (
      <aside className="w-80 shrink-0 border-l border-zinc-800/90 bg-[#11141c] p-5 flex items-center justify-center text-xs text-zinc-500">
        {t("Seleciona uma fotografia para inspecionar métricas IA, olhos e EXIF.")}
      </aside>
    );
  }

  const meta = STATUS_META[photo.ai_status] || STATUS_META.pending;
  const suggestion = isAISuggestion(photo.decision_details.ai_suggestion)
    ? STATUS_META[photo.decision_details.ai_suggestion]
    : null;

  return (
    <aside className="w-80 shrink-0 border-l border-zinc-800/90 bg-[#11141c] overflow-y-auto p-4 space-y-5">
      {/* AI Decision Card */}
      <div className={`rounded-xl border p-3.5 ${meta.bg} ${meta.border}`}>
        <div className="flex items-center justify-between gap-2">
          <span className={`text-xs font-bold uppercase tracking-wide ${meta.color}`}>
            {t(getStatusLabel(photo.ai_status, photo.analyzed))}
          </span>
          <span className="rounded-md bg-black/40 px-2 py-0.5 text-xs font-mono font-bold text-white">
            {t("Score")} {Math.round(photo.overall_score)}
          </span>
        </div>
        <p className="text-xs text-zinc-200 mt-2 leading-relaxed">
          {t(photo.decision_reason || "A aguardar análise...")}
        </p>
        {suggestion && (
          <div className={`inline-flex mt-2 rounded-md border px-2 py-1 text-[10px] font-semibold ${suggestion.bg} ${suggestion.color} ${suggestion.border}`}>
            {t("Sugestão IA: {status}", { status: t(suggestion.label) })}
          </div>
        )}
        <div className="flex items-center gap-2 mt-2 text-[10px] text-zinc-300/80 uppercase">
          <span className="rounded bg-black/30 px-1.5 py-0.5">{t(photo.detected_category)}</span>
          {photo.detected_category_confidence > 0 && (
            <span
              className="rounded bg-black/30 px-1.5 py-0.5 normal-case"
              title={t("Pontuação relativa do modelo; não é uma probabilidade calibrada.")}
            >
              {t("Confiança IA: {percent}%", {
                percent: Math.round(photo.detected_category_confidence * 100),
              })}
            </span>
          )}
          {photo.stack_size > 1 && (
            <span className="rounded bg-black/30 px-1.5 py-0.5">
              {t("Stack #{id} ({count} fotos)", { id: photo.stack_id ?? "", count: photo.stack_size })}
            </span>
          )}
        </div>
      </div>

      {/* Face & Eye Loupe (Signature Aftershoot panel) */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
            <Eye className="w-3.5 h-3.5 text-emerald-400" />
            {t("Face & Eye Loupe")} ({photo.faces.length})
          </span>
        </div>

        {photo.faces.length === 0 ? (
          <div className="rounded-xl border border-zinc-800 bg-[#0b0d12] p-3 text-xs text-zinc-500">
            {t("Sem rostos detetados (critério de paisagem/cena aplicado).")}
          </div>
        ) : (
          <div className="space-y-3">
            {photo.faces.map((f) => {
              const faceSrc = resolveMediaUrl(f.crop_url, apiBase);
              const leSrc = resolveMediaUrl(f.left_eye_crop_url, apiBase);
              const reSrc = resolveMediaUrl(f.right_eye_crop_url, apiBase);

              return (
                <div
                  key={f.id}
                  className="rounded-xl border border-zinc-800 bg-[#0b0d12] p-2.5 space-y-2"
                >
                  <div className="flex items-center gap-2.5">
                    {faceSrc && (
                      <img
                        src={faceSrc}
                        alt={t("Rosto {number}", { number: f.face_index + 1 })}
                        className="w-16 h-16 rounded-lg object-cover border border-zinc-700"
                      />
                    )}
                    <div className="flex-1 grid grid-cols-2 gap-1.5">
                      {leSrc && (
                        <div className="space-y-0.5">
                          <img
                            src={leSrc}
                            alt={t("Olho Esq")}
                            className="w-full h-11 rounded object-cover border border-zinc-700"
                          />
                          <div className="text-[9px] text-center text-zinc-400 font-mono">
                            {t("Esq:")} {Math.round((1 - f.blink_left) * 100)}%
                          </div>
                        </div>
                      )}
                      {reSrc && (
                        <div className="space-y-0.5">
                          <img
                            src={reSrc}
                            alt={t("Olho Dir")}
                            className="w-full h-11 rounded object-cover border border-zinc-700"
                          />
                          <div className="text-[9px] text-center text-zinc-400 font-mono">
                            {t("Dir:")} {Math.round((1 - f.blink_right) * 100)}%
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] pt-1 border-t border-zinc-800/80">
                    <span
                      className={`inline-flex items-center gap-1 font-medium ${
                        f.eyes_closed ? "text-orange-400" : "text-emerald-400"
                      }`}
                    >
                      {f.eyes_closed ? (
                        <>
                          <EyeOff className="w-3 h-3" /> {t("Olhos Fechados")}
                        </>
                      ) : (
                        <>
                          <Eye className="w-3 h-3" /> {t("Olhos Abertos")}
                        </>
                      )}
                    </span>
                    <span className="inline-flex items-center gap-1 text-zinc-400 font-mono">
                      <Smile className="w-3 h-3 text-sky-400" />
                      {Math.round(f.smile_score * 100)}% · {t("Foco")} {Math.round(f.eye_sharpness)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Technical Score Breakdown */}
      <div className="space-y-2.5">
        <span className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
          {t("Métricas Técnicas IA")}
        </span>
        {photo.face_count > 0 && (
          <>
            <ScoreBar label={t("Nitidez nos Olhos")} value={photo.eye_sharpness} accent="bg-emerald-400" />
            <ScoreBar label={t("Olhos Abertos")} value={photo.eyes_open_score} accent="bg-teal-400" />
            <ScoreBar label={t("Expressão / Sorriso")} value={photo.expression_score} accent="bg-sky-400" />
          </>
        )}
        <ScoreBar label={t("Nitidez Sujeito")} value={photo.subject_sharpness} accent="bg-emerald-400" />
        <ScoreBar label={t("Nitidez Global")} value={photo.global_sharpness} accent="bg-indigo-400" />
        <ScoreBar label={t("Exposição")} value={photo.exposure_score} accent="bg-amber-400" />
        <ScoreBar label={t("Composição")} value={photo.composition_score} accent="bg-purple-400" />
      </div>

      {/* User Controls (Pick/Reject, Stars, Colors) */}
      <div className="space-y-3 pt-2 border-t border-zinc-800/80">
        <span className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
          {t("Decisão Manual")}
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          <button
            onClick={() => onSetFlag(photo.user_flag === "pick" ? "none" : "pick")}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-medium border transition ${
              photo.user_flag === "pick"
                ? "border-emerald-400 bg-emerald-500 text-zinc-950"
                : "border-zinc-800 bg-[#0b0d12] text-zinc-300 hover:border-emerald-500/50"
            }`}
          >
            <Check className="w-3.5 h-3.5" />
            {t("Pick (P)")}
          </button>
          <button
            onClick={() => onSetFlag(photo.user_flag === "reject" ? "none" : "reject")}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-medium border transition ${
              photo.user_flag === "reject"
                ? "border-rose-400 bg-rose-500 text-white"
                : "border-zinc-800 bg-[#0b0d12] text-zinc-300 hover:border-rose-500/50"
            }`}
          >
            <X className="w-3.5 h-3.5" />
            {t("Reject (X)")}
          </button>
          <button
            onClick={() => onSetFlag("none")}
            className="rounded-lg py-1.5 text-xs border border-zinc-800 bg-[#0b0d12] text-zinc-400 hover:text-white"
          >
            {t("Limpar (U)")}
          </button>
        </div>

        {/* Stars */}
        <div className="flex items-center justify-between">
          <span className="text-xs text-zinc-400">{t("Estrelas (1–5):")}</span>
          <div className="flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((s) => (
              <button
                key={s}
                onClick={() => onSetRating(photo.rating === s ? 0 : s)}
                className="p-0.5 text-amber-400 hover:scale-110 transition"
              >
                <Star
                  className={`w-4 h-4 ${
                    s <= photo.rating ? "fill-amber-400" : "text-zinc-700"
                  }`}
                />
              </button>
            ))}
          </div>
        </div>

        {/* Color Labels */}
        <div className="flex items-center justify-between">
          <span className="text-xs text-zinc-400">{t("Cor (6–9):")}</span>
          <div className="flex items-center gap-2">
            {(["none", "red", "yellow", "green", "blue", "purple"] as ColorLabel[]).map((c) => (
              <button
                key={c}
                onClick={() => onSetColor(c)}
                className={`w-4 h-4 rounded-full ${COLOR_DOT_CLASS[c]} ${
                  photo.color_label === c
                    ? "ring-2 ring-white ring-offset-2 ring-offset-[#11141c]"
                    : "opacity-75 hover:opacity-100"
                }`}
                title={t(c)}
              />
            ))}
          </div>
        </div>
      </div>

      {/* EXIF & File Metadata */}
      <div className="space-y-2 pt-2 border-t border-zinc-800/80 text-[11px]">
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
          <Camera className="w-3.5 h-3.5" />
          {t("EXIF & Ficheiro")}
        </div>
        <div className="rounded-xl border border-zinc-800 bg-[#0b0d12] p-3 space-y-1.5 text-zinc-300">
          <div className="flex justify-between gap-2">
            <span className="text-zinc-500">{t("Ficheiro")}</span>
            <span className="truncate font-mono">{photo.file_name}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-zinc-500">{t("Resolução")}</span>
            <span className="font-mono">
              {photo.width} × {photo.height}
            </span>
          </div>
          {photo.camera_model && (
            <div className="flex justify-between gap-2">
              <span className="text-zinc-500">{t("Câmara")}</span>
              <span className="truncate">{photo.camera_model}</span>
            </div>
          )}
          {photo.lens_model && (
            <div className="flex justify-between gap-2">
              <span className="text-zinc-500">{t("Objetiva")}</span>
              <span className="truncate">{photo.lens_model}</span>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <span className="text-zinc-500">{t("Definições")}</span>
            <span className="font-mono">
              {photo.focal_length ? `${photo.focal_length}mm ` : ""}
              {photo.aperture ? `f/${photo.aperture} ` : ""}
              {photo.shutter_speed ? `${photo.shutter_speed} ` : ""}
              {photo.iso ? `ISO ${photo.iso}` : ""}
            </span>
          </div>
          {photo.captured_at && (
            <div className="flex justify-between gap-2">
              <span className="text-zinc-500">{t("Captura")}</span>
              <span className="font-mono">{photo.captured_at.replace("T", " ").slice(0, 19)}</span>
            </div>
          )}
          {photo.paired_raw_path && (
            <div className="flex items-center gap-1 text-[10px] text-emerald-400 pt-1">
              <Info className="w-3 h-3 shrink-0" />
              {t("RAW emparelhado:")} {photo.paired_raw_path.split(/[\\/]/).pop()}
            </div>
          )}
        </div>

        {window.cullAPI?.isElectron && (
          <button
            onClick={() => window.cullAPI?.revealInFinder(photo.paired_raw_path || photo.file_path)}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-[#0b0d12] hover:bg-zinc-800 py-1.5 text-xs text-zinc-300 transition"
          >
            <FolderOpen className="w-3.5 h-3.5 text-emerald-400" />
            {t("Mostrar no Finder")}
          </button>
        )}
      </div>
    </aside>
  );
};
