import React, { useState } from "react";
import { SlidersHorizontal, Sparkles, X } from "lucide-react";
import {
  AGGRESSIVENESS_PRESETS,
  Aggressiveness,
  CullingMode,
  CullingSettings,
  SessionProfile,
} from "../types/cull";
import { useI18n } from "../i18n";

interface CullingSettingsModalProps {
  settings: CullingSettings;
  onClose: () => void;
  onApply: (next: CullingSettings) => Promise<void>;
}

export const CullingSettingsModal: React.FC<CullingSettingsModalProps> = ({
  settings: initial,
  onClose,
  onApply,
}) => {
  const { t } = useI18n();
  const [settings, setSettings] = useState<CullingSettings>(initial);
  const [saving, setSaving] = useState(false);

  const setAgg = (agg: Aggressiveness) => {
    setSettings((prev) => ({
      ...prev,
      aggressiveness: agg,
      ...AGGRESSIVENESS_PRESETS[agg],
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onApply(settings);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-xl rounded-2xl border border-zinc-800 bg-[#141720] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-5 h-5 text-emerald-400" />
            <h2 className="text-base font-semibold text-zinc-100">
              {t("Ajustar Regras de Culling IA (Instantâneo)")}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[78vh] overflow-y-auto text-sm">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] uppercase tracking-wider text-zinc-400 mb-1">
                {t("Modo de Culling")}
              </label>
              <select
                value={settings.culling_mode}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, culling_mode: e.target.value as CullingMode }))
                }
                className="w-full rounded-xl border border-zinc-700 bg-[#0d0f14] px-3 py-2 text-xs text-zinc-100"
              >
                <option value="automated">{t("Automated AI Culling")}</option>
                <option value="ai_assisted">{t("AI-Assisted Culling")}</option>
                <option value="manual">{t("Manual Culling")}</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] uppercase tracking-wider text-zinc-400 mb-1">
                {t("Perfil de Sessão (Critério IA)")}
              </label>
              <select
                value={settings.session_profile}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, session_profile: e.target.value as SessionProfile }))
                }
                className="w-full rounded-xl border border-zinc-700 bg-[#0d0f14] px-3 py-2 text-xs text-zinc-100"
              >
                <option value="auto">{t("Automático (Deteção de Cena)")}</option>
                <option value="portrait">{t("Portrait / Retrato")}</option>
                <option value="wedding_event">{t("Casamento / Eventos")}</option>
                <option value="landscape">{t("Landscape / Arquitetura")}</option>
                <option value="sports_action">{t("Desporto / Ação")}</option>
                <option value="product">{t("Produto / Detalhes")}</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] uppercase tracking-wider text-zinc-400 mb-2">
              {t("Presets de Agressividade")}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(["conservative", "balanced", "aggressive"] as Aggressiveness[]).map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => setAgg(a)}
                  className={`rounded-xl py-2 text-xs font-semibold border capitalize transition ${
                    settings.aggressiveness === a
                      ? "border-emerald-500 bg-emerald-500/15 text-emerald-300"
                      : "border-zinc-800 bg-[#0d0f14] text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {a === "conservative"
                    ? t("Conservador")
                    : a === "balanced"
                    ? t("Equilibrado")
                    : t("Agressivo")}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-4 pt-2 border-t border-zinc-800/80">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-zinc-300">{t("Sensibilidade de Duplicados (Similaridade)")}</span>
                <span className="font-mono text-emerald-400">
                  {Math.round(settings.duplicate_similarity_threshold * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.70}
                max={0.97}
                step={0.01}
                value={settings.duplicate_similarity_threshold}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    duplicate_similarity_threshold: Number(e.target.value),
                  }))
                }
                className="w-full accent-emerald-500"
              />
              <p className="text-[11px] text-zinc-500">
                {t("Valores mais baixos agrupam mais fotos parecidas no mesmo stack.")}
              </p>
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-zinc-300">{t("Janela Temporal de Rajadas (EXIF)")}</span>
                <span className="font-mono text-emerald-400">
                  {settings.duplicate_time_window_sec}s
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={45}
                step={1}
                value={settings.duplicate_time_window_sec}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    duplicate_time_window_sec: Number(e.target.value),
                  }))
                }
                className="w-full accent-emerald-500"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-zinc-300">{t("Tolerância a Olhos Fechados (Blink Threshold)")}</span>
                <span className="font-mono text-emerald-400">
                  {Math.round(settings.closed_eyes_tolerance * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.25}
                max={0.85}
                step={0.02}
                value={settings.closed_eyes_tolerance}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    closed_eyes_tolerance: Number(e.target.value),
                  }))
                }
                className="w-full accent-emerald-500"
              />
              <p className="text-[11px] text-zinc-500">
                {t("Mais baixo = mais rigoroso a rejeitar qualquer piscar de olhos.")}
              </p>
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-zinc-300">{t("Nitidez Mínima Exigida")}</span>
                <span className="font-mono text-emerald-400">
                  {Math.round(settings.sharpness_min_threshold)}/100
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={75}
                step={1}
                value={settings.sharpness_min_threshold}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    sharpness_min_threshold: Number(e.target.value),
                  }))
                }
                className="w-full accent-emerald-500"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-zinc-300">{t("Foco dos Olhos")}</span>
                <span className="font-mono text-emerald-400">
                  {Math.round(settings.eye_sharpness_threshold)}/100
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={75}
                step={1}
                value={settings.eye_sharpness_threshold}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    eye_sharpness_threshold: Number(e.target.value),
                  }))
                }
                className="w-full accent-emerald-500"
              />
              <p className="text-[11px] text-zinc-500">
                {t("Rejeita fotos de pessoas quando os olhos detetados estão abaixo deste limite.")}
              </p>
            </div>

            <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.require_detected_eyes}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    require_detected_eyes: e.target.checked,
                  }))
                }
                className="rounded border-zinc-700 bg-zinc-900 text-emerald-500"
              />
              {t("Selecionar apenas fotos com olhos de pessoas detetados")}
            </label>

            <div className="grid grid-cols-2 gap-4 items-center">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-zinc-300">{t("Máx. Selecionadas / Stack")}</span>
                  <span className="font-mono text-emerald-400">{settings.max_keepers_per_stack}</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={settings.max_keepers_per_stack}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      max_keepers_per_stack: Number(e.target.value),
                    }))
                  }
                  className="w-full accent-emerald-500"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer pt-3">
                <input
                  type="checkbox"
                  checked={settings.keep_singletons_even_if_soft}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      keep_singletons_even_if_soft: e.target.checked,
                    }))
                  }
                  className="rounded border-zinc-700 bg-zinc-900 text-emerald-500"
                />
                {t("Manter fotos únicas mesmo suaves")}
              </label>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-zinc-800 bg-[#11141c]">
          <button
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-xs font-medium text-zinc-400 hover:text-zinc-200"
          >
            {t("Cancelar")}
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-5 py-2 text-xs font-semibold text-zinc-950 transition"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {saving ? t("A recalcular...") : t("Aplicar Re-Cull Instantâneo")}
          </button>
        </div>
      </div>
    </div>
  );
};
