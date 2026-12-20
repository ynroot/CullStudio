import React, { useEffect, useState } from "react";
import { Download, ScrollText, X } from "lucide-react";
import { api, downloadCullLog } from "../api/client";
import { useI18n } from "../i18n";

type RunSummary = {
  run_id: string; kind: string; album_name: string; started_at: string;
  duration_sec?: number | null;
  summary?: { total: number; decisions: Record<string, number>; categories: Record<string, number>; stacks: number };
  ai_usage?: any;
};

export const CullLogsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useI18n();
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [selected, setSelected] = useState<any | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.listCullLogs().then(setRuns).catch((e) => setError(String(e?.message ?? e)));
  }, []);

  const open = async (runId: string) => {
    try { setSelected(await api.getCullLog(runId)); } catch (e: any) { setError(String(e?.message ?? e)); }
  };

  const photos = (selected?.photos ?? []).filter((p: any) =>
    !query || `${p.file_name} ${p.category} ${p.decision}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6" onClick={onClose}>
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-2xl border border-zinc-800 bg-[#11141c] text-zinc-200" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3">
          <h2 className="flex items-center gap-2 text-sm font-bold"><ScrollText className="h-4 w-4 text-emerald-400" />{t("Cull logs")}</h2>
          <button onClick={onClose} className="rounded-lg p-1 hover:bg-zinc-800"><X className="h-4 w-4" /></button>
        </div>
        {error && <p className="px-5 py-2 text-xs text-red-400">{error}</p>}
        <div className="grid min-h-0 flex-1 grid-cols-[280px_1fr]">
          <div className="overflow-y-auto border-r border-zinc-800 p-3">
            {runs.length === 0 && <p className="text-xs text-zinc-500">{t("No cull logs yet. Run a cull first.")}</p>}
            {runs.map((r) => (
              <button key={r.run_id} onClick={() => open(r.run_id)}
                className={`mb-2 w-full rounded-xl border px-3 py-2 text-left text-xs ${selected?.run_id === r.run_id ? "border-emerald-500/60 bg-emerald-500/10" : "border-zinc-800 bg-[#0d0f14] hover:border-zinc-700"}`}>
                <div className="font-semibold text-zinc-100">{r.album_name || `Album ${r.run_id}`}</div>
                <div className="text-zinc-500">{new Date(r.started_at).toLocaleString()} · {r.kind}</div>
                <div className="text-zinc-400">{r.summary?.total ?? 0} photos · {r.summary?.decisions?.selected ?? 0} keepers</div>
                {r.ai_usage?.clip_scene_model && !r.ai_usage.clip_scene_model.loaded && (
                  <div className="text-amber-400">{t("Scene AI unavailable — basic mode")}</div>)}
              </button>
            ))}
          </div>
          <div className="min-h-0 overflow-y-auto p-5 text-xs">
            {!selected && <p className="text-zinc-500">{t("Select a cull run to analyze it.")}</p>}
            {selected && (
              <>
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold">{selected.album_name}</span>
                  <span className="text-zinc-500">{new Date(selected.started_at).toLocaleString()}</span>
                  <span className="ml-auto flex gap-2">
                    {(["report", "txt", "json", "csv"] as const).map((fmt) => (
                      <button key={fmt} onClick={() => downloadCullLog(selected.run_id, fmt)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 hover:bg-zinc-800 ${fmt === "report" ? "border-emerald-500/60 bg-emerald-500/10 text-emerald-300" : "border-zinc-700"}`}>
                        <Download className="h-3 w-3" />{fmt === "report" ? t("Easy report") : fmt.toUpperCase()}
                      </button>
                    ))}
                  </span>
                </div>
                <div className="mb-4 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-[#0d0f14] p-3">
                    <div className="text-lg font-bold text-zinc-100">{selected.summary?.total ?? 0}</div>
                    <div className="text-zinc-500">{t("Photos checked")}</div>
                  </div>
                  <div className="rounded-xl bg-[#0d0f14] p-3">
                    <div className="text-lg font-bold text-emerald-400">{selected.summary?.decisions?.selected ?? 0}</div>
                    <div className="text-zinc-500">{t("Keepers")}</div>
                  </div>
                  <div className="rounded-xl bg-[#0d0f14] p-3">
                    <div className="text-lg font-bold text-red-400">{(selected.summary?.total ?? 0) - (selected.summary?.decisions?.selected ?? 0)}</div>
                    <div className="text-zinc-500">{t("Rejected")}</div>
                  </div>
                </div>
                <h3 className="mb-1 font-semibold text-zinc-100">{t("Why photos were rejected")}</h3>
                <div className="mb-4 rounded-xl bg-[#0d0f14] p-3 text-zinc-300">
                  {Object.entries(selected.summary?.decisions ?? {}).filter(([k]) => k !== "selected").length === 0
                    ? t("Nothing was rejected.")
                    : Object.entries(selected.summary?.decisions ?? {}).filter(([k]) => k !== "selected")
                        .map(([k, v]: any) => <div key={k} className="flex justify-between py-0.5"><span className="capitalize">{String(k).replace(/_/g, " ")}</span><span>{v}</span></div>)}
                </div>
                <h3 className="mb-1 font-semibold text-zinc-100">{t("Scenes found")}</h3>
                <div className="mb-4 rounded-xl bg-[#0d0f14] p-3 text-zinc-300">
                  {Object.entries(selected.summary?.categories ?? {})
                    .map(([k, v]: any) => <div key={k} className="flex justify-between py-0.5"><span className="capitalize">{String(k).replace(/_/g, " ")}</span><span>{v}</span></div>)}
                </div>
                <h3 className="mb-1 font-semibold text-zinc-100">{t("AI used")}</h3>
                <div className="mb-4 rounded-xl bg-[#0d0f14] p-3 text-zinc-300">
                  {selected.ai_usage?.clip_scene_model?.loaded
                    ? <div>{t("Scene AI: worked")} — {selected.ai_usage.clip_scene_model.photos_classified} {t("photos classified")}</div>
                    : <div className="text-amber-400">{t("Scene AI unavailable — basic mode")}{selected.ai_usage?.clip_scene_model?.error ? ` (${selected.ai_usage.clip_scene_model.error})` : ""}</div>}
                  <div>{t("Faces")}: {selected.ai_usage?.face_landmarker?.faces_detected ?? 0} {t("in")} {selected.ai_usage?.face_landmarker?.photos_with_faces ?? 0} {t("photos")}</div>
                  <div className="text-zinc-500">{t("Full technical log: use the TXT, JSON or CSV export above.")}</div>
                </div>
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Search photos...")}
                  className="mb-2 w-full rounded-lg border border-zinc-800 bg-[#0d0f14] px-3 py-2 outline-none" />
                <table className="w-full text-left">
                  <thead className="text-zinc-500"><tr><th className="py-1">File</th><th>Category</th><th>Faces</th><th>Score</th><th>Decision</th><th>Reason</th></tr></thead>
                  <tbody>
                    {photos.map((p: any) => (
                      <tr key={p.photo_id} className="border-t border-zinc-800/60">
                        <td className="py-1 pr-2">{p.file_name}</td><td>{p.category}</td><td>{p.face_count}</td>
                        <td>{p.score}</td><td>{p.decision}</td><td className="text-zinc-500">{p.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
