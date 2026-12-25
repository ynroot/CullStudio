import React, { useEffect, useRef } from "react";
import { resolveMediaUrl } from "../api/client";
import { Photo, STATUS_META } from "../types/cull";

interface FilmstripProps {
  photos: Photo[];
  apiBase: string;
  selectedId: number | null;
  onSelect: (photoId: number) => void;
}

export const Filmstrip: React.FC<FilmstripProps> = ({
  photos,
  apiBase,
  selectedId,
  onSelect,
}) => {
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [selectedId]);

  if (photos.length === 0) return null;

  return (
    <div className="h-24 shrink-0 border-t border-zinc-800/90 bg-[#0e1118] px-3 py-2 flex items-center gap-2 overflow-x-auto">
      {photos.slice(Math.max(0, photos.findIndex((x) => x.id === selectedId) - 30), Math.max(0, photos.findIndex((x) => x.id === selectedId) - 30) + 61).map((p) => {
        const active = p.id === selectedId;
        const meta = STATUS_META[p.ai_status] || STATUS_META.pending;
        const src = resolveMediaUrl(p.thumb_url || p.preview_url, apiBase);

        return (
          <button
            key={p.id}
            ref={active ? activeRef : null}
            onClick={() => onSelect(p.id)}
            className={`relative h-[74px] w-[96px] shrink-0 rounded-lg overflow-hidden border-2 transition ${
              active
                ? "border-emerald-400 ring-2 ring-emerald-400/30 scale-[1.03]"
                : "border-zinc-800 hover:border-zinc-600 opacity-80 hover:opacity-100"
            }`}
            title={p.file_name}
          >
            {src && (
              <img
                src={src}
                alt={p.file_name}
                loading="lazy"
                className="w-full h-full object-cover"
              />
            )}
            <div className={`absolute bottom-0 inset-x-0 h-1 ${meta.dot}`} />
          </button>
        );
      })}
    </div>
  );
};
