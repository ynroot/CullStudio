import React from "react";
import {
  AlertTriangle,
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
} from "lucide-react";
import {
  AIStatus,
  COLOR_DOT_CLASS,
  ColorLabel,
  FilterState,
  Photo,
  SortField,
} from "../types/cull";
import { useI18n } from "../i18n";

interface FilterSidebarProps {
  photos: Photo[];
  filters: FilterState;
  onChange: (next: FilterState) => void;
  onReset: () => void;
}

export const FilterSidebar: React.FC<FilterSidebarProps> = ({
  photos,
  filters,
  onChange,
  onReset,
}) => {
  const { t } = useI18n();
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
    const lenses = new Set<string>();

    for (const p of photos) {
      map[p.ai_status] = (map[p.ai_status] || 0) + 1;
      if (["blurry", "closed_eyes", "bad_exposure", "accidental"].includes(p.ai_status)) {
        map.rejected_any += 1;
      }
      if (p.detected_category) categories.add(p.detected_category);
      if (p.lens_model) lenses.add(p.lens_model);
    }

    return {
      map,
      categories: Array.from(categories).sort(),
      lenses: Array.from(lenses).sort(),
    };
  }, [photos]);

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
    filters.minRating > 0 ||
    filters.colorFilter !== "all" ||
    filters.categoryFilter !== "all" ||
    filters.lensFilter !== "all" ||
    filters.onlyWithFaces ||
    filters.searchQuery.trim() !== "";

  return (
    <aside className="w-64 shrink-0 border-r border-zinc-800/90 bg-[#11141c] flex flex-col overflow-y-auto">
      <div className="p-3.5 space-y-5">
        {/* Search */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-2.5" />
          <input
            type="text"
            value={filters.searchQuery}
            onChange={(e) => onChange({ ...filters, searchQuery: e.target.value })}
            placeholder={t("Procurar ficheiro...")}
            className="w-full rounded-xl border border-zinc-800 bg-[#0b0d12] pl-8 pr-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        {/* Sort */}
        <div>
          <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-1.5">
            {t("Ordenar por")}
          </label>
          <select
            value={filters.sortBy}
            onChange={(e) => onChange({ ...filters, sortBy: e.target.value as SortField })}
            className="w-full rounded-lg border border-zinc-800 bg-[#0b0d12] px-2.5 py-1.5 text-xs text-zinc-200 focus:border-emerald-500 focus:outline-none"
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
            <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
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
          <div className="space-y-1">
            {statusItems.map((item) => {
              const active = filters.statusFilter === item.id;
              const cnt = counts.map[item.id as AIStatus | "all"] ?? 0;
              return (
                <button
                  key={item.id}
                  onClick={() => onChange({ ...filters, statusFilter: item.id })}
                  className={`w-full flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition ${
                    active
                      ? "bg-emerald-500/15 text-white border border-emerald-500/40"
                      : "text-zinc-300 hover:bg-zinc-800/60 border border-transparent"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    {item.icon}
                    <span>{t(item.label)}</span>
                  </span>
                  <span className="text-[11px] font-mono text-zinc-400">{cnt}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* User Flags */}
        <div>
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">
            {t("Flags Manuais")}
          </span>
          <div className="grid grid-cols-3 gap-1.5">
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
                className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-medium border transition ${
                  filters.flagFilter === f.id
                    ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                    : "border-zinc-800 bg-[#0b0d12] text-zinc-400 hover:text-zinc-200"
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
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">
            {t("Estrelas Mínimas")}
          </span>
          <div className="flex items-center gap-1">
            {[0, 1, 2, 3, 4, 5].map((r) => (
              <button
                key={r}
                onClick={() => onChange({ ...filters, minRating: r })}
                className={`flex-1 flex items-center justify-center gap-0.5 rounded-lg py-1.5 text-xs border transition ${
                  filters.minRating === r
                    ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                    : "border-zinc-800 bg-[#0b0d12] text-zinc-400 hover:text-zinc-200"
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
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">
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
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-1">
                {t("Categoria Detetada")}
              </label>
              <select
                value={filters.categoryFilter}
                onChange={(e) => onChange({ ...filters, categoryFilter: e.target.value })}
                className="w-full rounded-lg border border-zinc-800 bg-[#0b0d12] px-2.5 py-1.5 text-xs text-zinc-200"
              >
                <option value="all">{t("Todas as Categorias")}</option>
                {counts.categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {t(cat)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {counts.lenses.length > 0 && (
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-1">
                {t("Objetiva (EXIF)")}
              </label>
              <select
                value={filters.lensFilter}
                onChange={(e) => onChange({ ...filters, lensFilter: e.target.value })}
                className="w-full rounded-lg border border-zinc-800 bg-[#0b0d12] px-2.5 py-1.5 text-xs text-zinc-200"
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
        </div>
      </div>
    </aside>
  );
};
