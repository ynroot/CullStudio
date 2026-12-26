import React from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  EyeOff,
  Filter,
  Flag,
  Focus,
  Layers,
  Search,
  Star,
  SunDim,
  Users,
  X,
} from "lucide-react";
import { resolveMediaUrl } from "../api/client";
import {
  AIStatus,
  COLOR_DOT_CLASS,
  ColorLabel,
  FilterState,
  isRejectedPhoto,
  Photo,
  SortField,
} from "../types/cull";
import { useI18n } from "../i18n";

interface FilterSidebarProps {
  photos: Photo[];
  visiblePhotos: Photo[];
  apiBase: string;
  selectedId: number | null;
  filters: FilterState;
  onChange: (next: FilterState) => void;
  onNavigateToPhoto: (photo: Photo) => void;
  onReset: () => void;
}

export const FilterSidebar: React.FC<FilterSidebarProps> = ({
  photos,
  visiblePhotos,
  apiBase,
  selectedId,
  filters,
  onChange,
  onNavigateToPhoto,
  onReset,
}) => {
  const { t } = useI18n();
  const [faceCursor, setFaceCursor] = React.useState(0);
  const faceNavigationPhotoId = React.useRef<number | null>(null);
  const counts = React.useMemo(() => {
    const map: Record<string, number> = {
      all: photos.length,
      selected: 0,
      duplicate: 0,
      blurry: 0,
      closed_eyes: 0,
      bad_exposure: 0,
      accidental: 0,
      rejected_any: 0,
    };
    const categories = new Set<string>();
    const categoryCounts = new Map<string, number>();
    const lenses = new Set<string>(); const cameras = new Set<string>();

    for (const p of photos) {
      map[p.ai_status] = (map[p.ai_status] || 0) + 1;
      const category = p.category_correction ?? p.detected_category;
      if (category) {
        categories.add(category);
        categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + 1);
      }
      if (p.lens_model) lenses.add(p.lens_model); if (p.camera_model) cameras.add(p.camera_model);
    }

    map.rejected_any = photos.filter(isRejectedPhoto).length;

    return {
      map,
      categories: Array.from(categories).sort(),
      categoryCounts,
      lenses: Array.from(lenses).sort(), cameras: Array.from(cameras).sort(),
    };
  }, [photos]);
  const detectedFaces = React.useMemo(
    () =>
      visiblePhotos.flatMap((photo) =>
        photo.faces.map((face) => ({ photo, face }))
      ),
    [visiblePhotos]
  );
  const safeFaceCursor = Math.min(faceCursor, Math.max(detectedFaces.length - 1, 0));
  const activeFace = detectedFaces[safeFaceCursor];

  React.useEffect(() => {
    if (faceCursor >= detectedFaces.length) {
      setFaceCursor(Math.max(detectedFaces.length - 1, 0));
    }
  }, [detectedFaces.length, faceCursor]);

  React.useEffect(() => {
    if (faceNavigationPhotoId.current === selectedId) {
      faceNavigationPhotoId.current = null;
      return;
    }
    const index = detectedFaces.findIndex(({ photo }) => photo.id === selectedId);
    if (index >= 0) setFaceCursor(index);
  }, [detectedFaces, selectedId]);

  const navigateFace = (index: number) => {
    const entry = detectedFaces[index];
    if (!entry) return;
    setFaceCursor(index);
    faceNavigationPhotoId.current = entry.photo.id;
    onNavigateToPhoto(entry.photo);
  };

  const statusItems: {
    id: FilterState["statusFilter"];
    label: string;
    icon: React.ReactNode;
    dot: string;
  }[] = [
    {
      id: "all",
      label: "Todas as Fotos",
      icon: <Filter className="w-3.5 h-3.5 text-zinc-400" />,
      dot: "bg-zinc-500",
    },
    {
      id: "selected",
      label: "Selecionadas (Key)",
      icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />,
      dot: "bg-emerald-400",
    },
    {
      id: "rejected_any",
      label: "Todas as Rejeitadas",
      icon: <X className="w-3.5 h-3.5 text-rose-400" />,
      dot: "bg-rose-400",
    },
    {
      id: "pending",
      label: "A rever",
      icon: <Focus className="w-3.5 h-3.5 text-zinc-300" />,
      dot: "bg-zinc-400",
    },
    {
      id: "duplicate",
      label: "Duplicados",
      icon: <Layers className="w-3.5 h-3.5 text-amber-400" />,
      dot: "bg-amber-400",
    },
    {
      id: "blurry",
      label: "Desfocadas",
      icon: <Focus className="w-3.5 h-3.5 text-rose-400" />,
      dot: "bg-rose-400",
    },
    {
      id: "closed_eyes",
      label: "Olhos Fechados",
      icon: <EyeOff className="w-3.5 h-3.5 text-orange-400" />,
      dot: "bg-orange-400",
    },
    {
      id: "bad_exposure",
      label: "Má Exposição",
      icon: <SunDim className="w-3.5 h-3.5 text-fuchsia-400" />,
      dot: "bg-fuchsia-400",
    },
    {
      id: "accidental",
      label: "Acidentais",
      icon: <AlertTriangle className="w-3.5 h-3.5 text-red-400" />,
      dot: "bg-red-500",
    },
  ];

  const hasActiveFilters =
    filters.statusFilter !== "all" ||
    filters.flagFilter !== "all" ||
    filters.ratingFilter > 0 ||
    filters.colorFilter !== "all" ||
    filters.categoryFilter !== "all" ||
    filters.lensFilter !== "all" || filters.cameraFilter !== "all" || filters.isoFilter !== "all" || filters.focalFilter !== "all" || filters.apertureFilter !== "all" || filters.shutterFilter !== "all" ||
    filters.onlyWithFaces ||
    filters.searchQuery.trim() !== "";

  return (
    <aside className="w-60 shrink-0 border-r border-white/[0.06] bg-[#11141c] flex flex-col overflow-y-auto">
      <div className="p-3 space-y-4">
        {/* Search */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={filters.searchQuery}
            onChange={(e) => onChange({ ...filters, searchQuery: e.target.value })}
            placeholder={t("Procurar ficheiro...")}
            className="h-7 w-full rounded-lg border border-transparent bg-white/[0.06] pl-8 pr-3 text-[13px] text-zinc-100 placeholder:text-zinc-500 focus:bg-white/[0.08]"
          />
        </div>

        {/* Sort */}
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-1.5">
            {t("Ordenar por")}
          </label>
          <select
            value={filters.sortBy}
            onChange={(e) => onChange({ ...filters, sortBy: e.target.value as SortField })}
            className="h-7 w-full rounded-md border border-white/[0.06] bg-[#0b0d12] px-2.5 text-[13px] text-zinc-200"
          >
            <option value="capture">{t("Hora de Captura")}</option>
            <option value="score">{t("Score IA (Maior primeiro)")}</option>
            <option value="sharpness">{t("Nitidez (Maior primeiro)")}</option>
            <option value="name">{t("Nome do Ficheiro")}</option>
          </select>
        </div>

        {/* AI Culling Status */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              {t("Classificação IA")}
            </span>
            {hasActiveFilters && (
              <button
                onClick={onReset}
                className="text-[10px] font-medium text-emerald-400 hover:underline"
              >
                {t("Limpar filtros")}
              </button>
            )}
          </div>
          <div className="space-y-0.5">
            {statusItems.map((item) => {
              const active = filters.statusFilter === item.id;
              const cnt =
                item.id === "rejected_any"
                  ? counts.map.rejected_any
                  : counts.map[item.id as AIStatus | "all"] ?? 0;
              return (
                <button
                  key={item.id}
                  onClick={() => onChange({ ...filters, statusFilter: item.id })}
                  className={`flex h-7 w-full items-center justify-between rounded-md px-2 text-[13px] transition ${
                    active
                      ? "bg-emerald-500/15 text-emerald-100"
                      : "text-zinc-300 hover:bg-white/[0.04]"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    {item.icon}
                    <span>{t(item.label)}</span>
                  </span>
                  <span className="text-[12px] tabular-nums text-zinc-400">{cnt}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* User Flags */}
        <div>
          <span className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">
            {t("Flags Manuais")}
          </span>
          <div className="grid grid-cols-3 gap-0.5 rounded-[7px] bg-white/[0.06] p-0.5">
            {(
              [
                { id: "all", label: "Todas" },
                { id: "pick", label: "Pick" },
                { id: "reject", label: "Reject" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                onClick={() => onChange({ ...filters, flagFilter: f.id })}
                className={`inline-flex h-6 items-center justify-center gap-1 rounded-[5px] text-[12px] font-medium transition ${
                  filters.flagFilter === f.id
                    ? "bg-white/[0.14] text-white shadow-sm"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {f.id !== "all" && <Flag className="w-3 h-3" />}
                {t(f.label)}
              </button>
            ))}
          </div>
        </div>

        {/* Star Rating */}
        <div>
          <span className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">
            {t("Classificação por estrelas")}
          </span>
          <div className="flex items-center gap-0.5 rounded-[7px] bg-white/[0.06] p-0.5">
            {[0, 1, 2, 3, 4, 5].map((r) => (
              <button
                key={r}
                onClick={() => onChange({ ...filters, ratingFilter: r })}
                className={`flex h-6 flex-1 items-center justify-center gap-0.5 rounded-[5px] text-[12px] tabular-nums transition ${
                  filters.ratingFilter === r
                    ? "bg-white/[0.14] text-amber-300 shadow-sm"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {r === 0 ? t("Todas") : `${r}`}
                {r > 0 && <Star className="w-2.5 h-2.5 fill-current" />}
              </button>
            ))}
          </div>
        </div>

        {/* Color Labels */}
        <div>
          <span className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">
            {t("Etiqueta de Cor")}
          </span>
          <div className="flex items-center gap-2">
            {(["all", "red", "yellow", "green", "blue", "purple"] as const).map((c) => {
              const active = filters.colorFilter === c;
              return (
                <button
                  key={c}
                  onClick={() => onChange({ ...filters, colorFilter: c })}
                  className={`h-6 w-6 rounded-full flex items-center justify-center text-[10px] transition ${
                    c === "all"
                      ? "bg-zinc-800 text-zinc-300 w-auto px-2"
                      : COLOR_DOT_CLASS[c as ColorLabel]
                  } ${active ? "ring-2 ring-white ring-offset-2 ring-offset-[#11141c]" : "opacity-75 hover:opacity-100"}`}
                >
                  {c === "all" ? t("Todas") : ""}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scene Category & Faces */}
        <div className="space-y-2.5 pt-2 border-t border-zinc-800/80">
          <label className="flex items-center justify-between text-xs text-zinc-300 cursor-pointer">
            <span className="inline-flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-sky-400" />
              {t("Apenas com rostos")}
            </span>
            <input
              type="checkbox"
              checked={filters.onlyWithFaces}
              onChange={(e) => onChange({ ...filters, onlyWithFaces: e.target.checked })}
              className="rounded border-zinc-700 bg-zinc-900 text-emerald-500"
            />
          </label>

          {counts.categories.length > 0 && (
            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-1.5">
                {t("Cenas detetadas")}
              </span>
              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => onChange({ ...filters, categoryFilter: "all" })}
                  className={`flex h-7 w-full items-center justify-between rounded-md px-2 text-[13px] transition ${
                    filters.categoryFilter === "all"
                      ? "bg-emerald-500/15 text-emerald-100"
                      : "text-zinc-300 hover:bg-white/[0.04]"
                  }`}
                >
                  <span>{t("Todas as Categorias")}</span>
                  <span className="tabular-nums text-zinc-400">{photos.length}</span>
                </button>
                {counts.categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    title={t("Mostrar fotos desta cena")}
                    onClick={() => onChange({ ...filters, categoryFilter: cat })}
                    className={`flex h-7 w-full items-center justify-between gap-1 rounded-md px-2 text-[13px] transition ${
                      filters.categoryFilter === cat
                        ? "bg-emerald-500/15 text-emerald-100"
                        : "text-zinc-300 hover:bg-white/[0.04]"
                    }`}
                  >
                    <span className="truncate">{t(cat)}</span>
                    <span className="tabular-nums text-zinc-400">{counts.categoryCounts.get(cat) ?? 0}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="border-t border-zinc-800/80 pt-2">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                {t("Rostos detetados")} ({detectedFaces.length})
              </span>
              {detectedFaces.length > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={safeFaceCursor === 0}
                    onClick={() => navigateFace(safeFaceCursor - 1)}
                    aria-label={t("Rosto anterior")}
                    className="rounded p-1 text-zinc-400 hover:bg-zinc-800 disabled:opacity-30"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="text-[11px] tabular-nums text-zinc-500">
                    {safeFaceCursor + 1}/{detectedFaces.length}
                  </span>
                  <button
                    type="button"
                    disabled={safeFaceCursor >= detectedFaces.length - 1}
                    onClick={() => navigateFace(safeFaceCursor + 1)}
                    aria-label={t("Rosto seguinte")}
                    className="rounded p-1 text-zinc-400 hover:bg-zinc-800 disabled:opacity-30"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
            {activeFace ? (
              <button
                type="button"
                onClick={() => onNavigateToPhoto(activeFace.photo)}
                className="flex w-full items-center gap-2 rounded-lg border border-zinc-800 bg-[#0b0d12] p-2 text-left hover:border-sky-500/50"
              >
                {activeFace.face.crop_url ? (
                  <img
                    src={resolveMediaUrl(activeFace.face.crop_url, apiBase)}
                    alt={t("Rosto {number}", { number: activeFace.face.face_index + 1 })}
                    className="h-12 w-12 shrink-0 rounded-md object-cover"
                  />
                ) : (
                  <Users className="h-8 w-8 shrink-0 text-sky-400" />
                )}
                <span className="min-w-0">
                  <span className="block truncate text-[11px] text-zinc-200">
                    {activeFace.photo.file_name}
                  </span>
                  <span className="block text-[10px] text-sky-300">
                    {t("Rosto {number}", { number: activeFace.face.face_index + 1 })}
                    {" · "}
                    {t("Abrir fotografia")}
                  </span>
                </span>
              </button>
            ) : (
              <p className="px-2 py-1 text-[12px] text-zinc-500">
                {t("Sem rostos detetados nos resultados atuais.")}
              </p>
            )}
          </div>

          {counts.lenses.length > 0 && (
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-1">
                {t("Objetiva (EXIF)")}
              </label>
              <select
                value={filters.lensFilter}
                onChange={(e) => onChange({ ...filters, lensFilter: e.target.value })}
                className="h-7 w-full rounded-md border border-white/[0.06] bg-[#0b0d12] px-2.5 text-[13px] text-zinc-200"
              >
                <option value="all">{t("Todas as Objetivas")}</option>
                {counts.lenses.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div><label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-1">Camera (EXIF)</label>
          <select value={filters.cameraFilter} onChange={(e)=>onChange({...filters,cameraFilter:e.target.value})} className="h-7 w-full rounded-md border border-white/[0.06] bg-[#0b0d12] px-2.5 text-[13px] text-zinc-200"><option value="all">All cameras</option>{counts.cameras.map(c=><option key={c} value={c}>{c}</option>)}</select></div>
          <div><label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-1">ISO</label>
          <select value={filters.isoFilter} onChange={(e)=>onChange({...filters,isoFilter:e.target.value})} className="h-7 w-full rounded-md border border-white/[0.06] bg-[#0b0d12] px-2.5 text-[13px] text-zinc-200"><option value="all">All ISO</option><option value="low">Low ≤800</option><option value="high">High ≥6400</option></select></div>
          <div><label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-1">Focal</label>
          <select value={filters.focalFilter} onChange={(e)=>onChange({...filters,focalFilter:e.target.value})} className="h-7 w-full rounded-md border border-white/[0.06] bg-[#0b0d12] px-2.5 text-[13px] text-zinc-200"><option value="all">All focal</option><option value="wide">Wide &lt;35mm</option><option value="normal">35–84mm</option><option value="tele">Tele ≥85mm</option></select></div><div><label className="block mb-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">APERTURE</label><select value={filters.apertureFilter} onChange={(e)=>onChange({...filters,apertureFilter:e.target.value})} className="h-7 w-full rounded-md border border-white/[0.06] bg-[#0b0d12] px-2.5 text-[13px] text-zinc-200"><option value="all">All aperture</option><option value="wide">Wide ≤f/2.8</option><option value="mid">Mid</option><option value="narrow">Narrow ≥f/8</option></select></div><div><label className="block mb-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">SHUTTER</label><select value={filters.shutterFilter} onChange={(e)=>onChange({...filters,shutterFilter:e.target.value})} className="h-7 w-full rounded-md border border-white/[0.06] bg-[#0b0d12] px-2.5 text-[13px] text-zinc-200"><option value="all">All shutter</option><option value="slow">Slow</option><option value="fast">Fast</option></select></div>
        </div>
      </div>
    </aside>
  );
};
