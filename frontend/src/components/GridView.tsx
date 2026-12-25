import React from "react";
import {
  Check,
  Columns2,
  Crown,
  EyeOff,
  Flag,
  Layers,
  Square,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { resolveMediaUrl } from "../api/client";
import {
  COLOR_DOT_CLASS,
  getStatusLabel,
  isAISuggestion,
  MAX_COMPARE_PHOTOS,
  Photo,
  STATUS_META,
  UserFlag,
} from "../types/cull";
import { useI18n } from "../i18n";

interface GridViewProps {
  photos: Photo[];
  apiBase: string;
  selectedId: number | null;
  thumbSize: number;
  collapseStacks: boolean;
  expandedStacks: Set<number>;
  compareSelectionIds: number[];
  restoreScrollTop: number;
  onScrollPositionChange: (scrollTop: number) => void;
  onSelectPhoto: (photoId: number) => void;
  onDoubleClickPhoto: (photoId: number) => void;
  onToggleStack: (stackId: number) => void;
  onCompareStack: (photo: Photo) => void;
  onToggleCompareSelection: (photoId: number) => void;
  onCompareSelected: () => void;
  onClearCompareSelection: () => void;
  onRemoveSelected: () => void;
  onSetFlag: (photoId: number, flag: UserFlag) => void;
}


interface PhotoCardProps {
  photo: Photo;
  apiBase: string;
  thumbSize: number;
  isSelected: boolean;
  compareIndex: number;
  isCompareSelectionFull: boolean;
  isExpanded: boolean;
  t: ReturnType<typeof useI18n>["t"];
  onSelectPhoto: (photoId: number) => void;
  onDoubleClickPhoto: (photoId: number) => void;
  onToggleStack: (stackId: number) => void;
  onCompareStack: (photo: Photo) => void;
  onToggleCompareSelection: (photoId: number) => void;
  onSetFlag: (photoId: number, flag: UserFlag) => void;
}

// Memoized so selection/filter changes in a large album only
// re-render the cards whose own props changed.
const PhotoCard = React.memo<PhotoCardProps>(
  ({
    photo,
    apiBase,
    thumbSize,
    isSelected,
    compareIndex,
    isCompareSelectionFull,
    isExpanded,
    t,
    onSelectPhoto,
    onDoubleClickPhoto,
    onToggleStack,
    onCompareStack,
    onToggleCompareSelection,
    onSetFlag,
  }) => {
    const isCompareSelected = compareIndex >= 0;
    const meta = STATUS_META[photo.ai_status] || STATUS_META.pending;
    const suggestion = isAISuggestion(photo.decision_details.ai_suggestion)
      ? STATUS_META[photo.decision_details.ai_suggestion]
      : null;
    const thumbSrc = resolveMediaUrl(photo.thumb_url || photo.preview_url, apiBase);
    const isStacked = Boolean(photo.stack_id && photo.stack_size > 1);

    return (
          <div
            data-photo-id={photo.id}
            ref={(el) => { if (el && !isSelected) delete el.dataset.scrolledFor; if (el && isSelected && el.dataset.scrolledFor !== String(photo.id)) { el.dataset.scrolledFor = String(photo.id); el.scrollIntoView({ block: "nearest" }); } }}
            onClick={() => onSelectPhoto(photo.id)}
            onDoubleClick={() => onDoubleClickPhoto(photo.id)}
          style={{
            // Skip rendering off-screen cards in very large albums; the
            // intrinsic size keeps scrollbar geometry approximately stable.
            contentVisibility: "auto",
            containIntrinsicSize: `auto ${Math.round(thumbSize * 0.75 + 42)}px`,
          }}
            className={`group relative overflow-hidden rounded-md bg-[#141822] transition cursor-pointer select-none ${
              isSelected
                ? "ring-4 ring-inset ring-emerald-300 shadow-[0_0_0_2px_rgba(16,185,129,0.9)]"
                : isCompareSelected
                ? "ring-2 ring-inset ring-sky-400"
                : photo.user_flag === "reject"
                ? "opacity-65 ring-1 ring-inset ring-white/10 hover:ring-white/25"
                : "ring-1 ring-inset ring-white/10 hover:ring-white/25"
            }`}
          >
            {/* Image box */}
            <div className="relative aspect-[4/3] bg-black/40 overflow-hidden">
              {thumbSrc ? (
                <img
                  src={thumbSrc}
                  alt={photo.file_name}
                  loading="lazy"
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-xs text-zinc-600">
                  {t("A carregar...")}
                </div>
              )}

              {/* Top-left AI Status Badge + Key Crown */}
              <div className="absolute top-2 left-2 flex items-center gap-1">
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold backdrop-blur-md border ${meta.bg} ${meta.color} ${meta.border}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                  {t(getStatusLabel(photo.ai_status, photo.analyzed))}
                </span>
                {suggestion && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold backdrop-blur-md border opacity-0 transition group-hover:opacity-100 ${suggestion.bg} ${suggestion.color} ${suggestion.border}`}
                    title={t("Sugestão IA: {status}", { status: t(suggestion.label) })}
                  >
                    {t("IA: {status}", { status: t(suggestion.label) })}
                  </span>
                )}
                {photo.is_stack_key && isStacked && (
                  <span
                    className="rounded-md bg-emerald-500/90 text-zinc-950 px-1.5 py-0.5 text-[10px] font-bold inline-flex items-center gap-0.5"
                    title={t("Key Photo do Stack")}
                  >
                    <Crown className="w-2.5 h-2.5" />
                    Key
                  </span>
                )}
              </div>

              {/* Top-right Stack Badge + Score */}
              <div className="absolute top-2 right-2 flex items-center gap-1">
                <button
                  onClick={(event) => {
                    event.stopPropagation();
                    onToggleCompareSelection(photo.id);
                  }}
                  disabled={!isCompareSelected && isCompareSelectionFull}
                  className={`inline-flex h-6 items-center gap-1 rounded-md border px-1.5 text-[10px] font-semibold backdrop-blur-md transition disabled:cursor-not-allowed ${isCompareSelected ? "" : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100"} ${
                    isCompareSelected
                      ? "border-sky-300 bg-sky-400 text-zinc-950"
                      : "border-zinc-600 bg-black/70 text-zinc-100 hover:border-sky-400 hover:text-sky-200"
                  }`}
                  aria-label={t(
                    isCompareSelectionFull && !isCompareSelected
                      ? "Limite de 10 fotos para comparação"
                      : isCompareSelected
                      ? "Remover da seleção para comparar"
                      : "Selecionar para comparar"
                  )}
                  title={t(
                    isCompareSelectionFull && !isCompareSelected
                      ? "Limite de 10 fotos para comparação"
                      : isCompareSelected
                      ? "Remover da seleção para comparar"
                      : "Selecionar para comparar"
                  )}
                >
                  {isCompareSelected ? <Check className="h-3 w-3" /> : <Square className="h-3 w-3" />}
                  {isCompareSelected ? compareIndex + 1 : ""}
                </button>
                {isStacked && photo.stack_id && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleStack(photo.stack_id!);
                    }}
                    className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold backdrop-blur-md border transition ${
                      isExpanded
                        ? "bg-amber-500 text-zinc-950 border-amber-400"
                        : "bg-black/70 text-amber-300 border-amber-500/40 hover:bg-amber-500 hover:text-zinc-950"
                    }`}
                    title={t(isExpanded ? "Colapsar stack" : "Expandir stack")}
                  >
                    <Layers className="w-3 h-3" />
                    {photo.stack_size}
                  </button>
                )}
                {photo.analyzed && (
                  <span className="rounded-md bg-black/70 backdrop-blur-md px-1.5 py-0.5 text-[11px] tabular-nums font-semibold text-zinc-100 border border-zinc-700/70 opacity-0 transition group-hover:opacity-100">
                    {Math.round(photo.overall_score)}
                  </span>
                )}
              </div>

              {/* Closed eyes indicator */}
              {photo.has_closed_eyes && (
                <div
                  className="absolute bottom-2 left-2 rounded-md bg-orange-500/90 text-zinc-950 px-1.5 py-0.5 text-[10px] font-bold inline-flex items-center gap-1"
                  title={t("Olhos fechados detetados")}
                >
                  <EyeOff className="w-3 h-3" />
                  Olhos
                </div>
              )}

              {/* Hover quick actions */}
              <div className="absolute bottom-2 right-2 flex items-center gap-1 pointer-events-none opacity-0 transition group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onSetFlag(photo.id, photo.user_flag === "pick" ? "none" : "pick");
                  }}
                  className={`p-1.5 rounded-lg backdrop-blur-md border transition ${
                    photo.user_flag === "pick"
                      ? "bg-emerald-500 text-zinc-950 border-emerald-400"
                      : "bg-black/70 text-zinc-200 border-zinc-700 hover:bg-emerald-500 hover:text-zinc-950"
                  }`}
                  title={t("Pick (P)")}
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onSetFlag(photo.id, photo.user_flag === "reject" ? "none" : "reject");
                  }}
                  className={`p-1.5 rounded-lg backdrop-blur-md border transition ${
                    photo.user_flag === "reject"
                      ? "bg-rose-500 text-white border-rose-400"
                      : "bg-black/70 text-zinc-200 border-zinc-700 hover:bg-rose-500 hover:text-white"
                  }`}
                  title={t("Reject (X)")}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
                {isStacked && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onCompareStack(photo);
                    }}
                    className="p-1.5 rounded-lg bg-black/70 text-zinc-200 border border-zinc-700 hover:bg-sky-500 hover:text-zinc-950 backdrop-blur-md transition"
                    title={t("Comparar Stack (C)")}
                  >
                    <Columns2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Footer info bar */}
            <div className="px-2 py-1.5 flex items-center justify-between gap-2 bg-[#141822]">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-zinc-200 truncate">
                  {photo.file_name}
                </div>
                <div className="flex items-center gap-1.5 text-[10px] text-zinc-500">
                  {photo.is_raw && (
                    <span className="rounded bg-zinc-800 px-1 text-[9px] font-semibold text-zinc-300">
                      RAW
                    </span>
                  )}
                  {photo.rating > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-amber-400">
                      {photo.rating}
                      <Star className="w-2.5 h-2.5 fill-current" />
                    </span>
                  )}
                  {photo.user_flag !== "none" && (
                    <span
                      className={`inline-flex items-center gap-0.5 ${
                        photo.user_flag === "pick" ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      <Flag className="w-2.5 h-2.5 fill-current" />
                    </span>
                  )}
                </div>
              </div>
              {photo.color_label !== "none" && (
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${COLOR_DOT_CLASS[photo.color_label]}`}
                />
              )}
            </div>
          </div>
    );
  }
);

export const GridView: React.FC<GridViewProps> = ({
  photos,
  apiBase,
  selectedId,
  thumbSize,
  collapseStacks,
  expandedStacks,
  compareSelectionIds,
  restoreScrollTop,
  onScrollPositionChange,
  onSelectPhoto,
  onDoubleClickPhoto,
  onToggleStack,
  onCompareStack,
  onToggleCompareSelection,
  onCompareSelected,
  onClearCompareSelection,
  onRemoveSelected,
  onSetFlag,
}) => {
  const { t } = useI18n();
  const scrollContainerRef = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = restoreScrollTop;
    }
  }, [restoreScrollTop]);

  const displayPhotos = React.useMemo(() => {
    if (!collapseStacks) return photos;
    const seenStacks = new Set<number>();
    const list: Photo[] = [];

    // Prefer stack key / highest scored photo as representative of collapsed stack
    const stackRep = new Map<number, Photo>();
    for (const p of photos) {
      if (p.stack_id && p.stack_size > 1) {
        const cur = stackRep.get(p.stack_id);
        if (!cur || (p.is_stack_key && !cur.is_stack_key) || p.overall_score > cur.overall_score) {
          stackRep.set(p.stack_id, p);
        }
      }
    }

    for (const p of photos) {
      if (p.stack_id && p.stack_size > 1 && !expandedStacks.has(p.stack_id)) {
        if (seenStacks.has(p.stack_id)) continue;
        seenStacks.add(p.stack_id);
        list.push(stackRep.get(p.stack_id) || p);
      } else {
        list.push(p);
      }
    }
    return list;
  }, [photos, collapseStacks, expandedStacks]);

  const compareIndexById = React.useMemo(
    () => new Map(compareSelectionIds.map((id, index) => [id, index])),
    [compareSelectionIds]
  );
  const isCompareSelectionFull = compareSelectionIds.length >= MAX_COMPARE_PHOTOS;

  if (displayPhotos.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-zinc-500">
        {t("Nenhuma fotografia corresponde aos filtros atuais.")}
      </div>
    );
  }

  return (
    <div
      ref={scrollContainerRef}
      onScroll={(event) => onScrollPositionChange(event.currentTarget.scrollTop)}
      className="flex-1 overflow-y-auto p-3 bg-[#0b0d12]"
    >
      <div className="sticky top-0 z-10 mb-3 flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-[#11141c]/95 px-3 py-2 backdrop-blur">
        <span className="text-xs text-zinc-300">
          {t("Fotos para comparar: {count}/{max}", {
            count: compareSelectionIds.length,
            max: MAX_COMPARE_PHOTOS,
          })}
        </span>
        <div className="flex items-center gap-2">
          {compareSelectionIds.length > 0 && (
            <button
              onClick={onClearCompareSelection}
              className="rounded-lg px-2.5 py-1.5 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-white"
            >
              {t("Limpar seleção")}
            </button>
          )}
          {compareSelectionIds.length > 0 && (
            <button
              onClick={onRemoveSelected}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-[11px] font-semibold text-rose-200 transition hover:bg-rose-500/20"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t("Remover selecionadas ({count})", { count: compareSelectionIds.length })}
            </button>
          )}
          <button
            onClick={onCompareSelected}
            disabled={compareSelectionIds.length < 2}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-[11px] font-semibold text-zinc-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Columns2 className="h-3.5 w-3.5" />
            {t("Comparar selecionadas")}
          </button>
        </div>
      </div>
      <div
        className="grid gap-2.5"
        style={{
          gridTemplateColumns: `repeat(auto-fill, minmax(${thumbSize}px, 1fr))`,
        }}
      >
        {displayPhotos.map((photo) => (
          <PhotoCard
            key={photo.id}
            photo={photo}
            apiBase={apiBase}
            thumbSize={thumbSize}
            isSelected={photo.id === selectedId}
            compareIndex={compareIndexById.get(photo.id) ?? -1}
            isCompareSelectionFull={isCompareSelectionFull}
            isExpanded={Boolean(photo.stack_id && expandedStacks.has(photo.stack_id))}
            t={t}
            onSelectPhoto={onSelectPhoto}
            onDoubleClickPhoto={onDoubleClickPhoto}
            onToggleStack={onToggleStack}
            onCompareStack={onCompareStack}
            onToggleCompareSelection={onToggleCompareSelection}
            onSetFlag={onSetFlag}
          />
        ))}
      </div>
    </div>
  );
};
