import React, { useEffect, useState } from "react";
import { MonitorCog, RotateCcw, X } from "lucide-react";
import { useI18n } from "../i18n";
import {
  AGGRESSIVENESS_PRESETS,
  Aggressiveness,
  CullingMode,
  CullingSettings,
  DEFAULT_SETTINGS,
  SessionProfile,
} from "../types/cull";

export interface AppPreferences {
  language: "system" | "pt" | "en" | "fr";
  reopenLastAlbum: boolean;
  includeSubfolders: boolean;
  preserveFolderStructure: boolean;
  includePairedRaw: boolean;
  externalApp: "Adobe Lightroom Classic" | "Capture One";
  startAtLogin: boolean;
  showDiagnosticInfo: boolean;
  defaultCulling: CullingSettings;
}

const STORAGE_KEY = "cullstudio.app-preferences.v1";

export const DEFAULT_PREFERENCES: AppPreferences = {
  language: "system",
  reopenLastAlbum: false,
  includeSubfolders: true,
  preserveFolderStructure: false,
  includePairedRaw: true,
  externalApp: "Adobe Lightroom Classic",
  startAtLogin: false,
  showDiagnosticInfo: false,
  defaultCulling: { ...DEFAULT_SETTINGS },
};

export function loadAppPreferences(): AppPreferences {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (!saved) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(saved) as Partial<AppPreferences>;
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
      defaultCulling: {
        ...DEFAULT_SETTINGS,
        ...(parsed.defaultCulling ?? {}),
      },
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

interface PreferencesModalProps {
  onClose: () => void;
  onSave: (preferences: AppPreferences) => void;
}

export const PreferencesModal: React.FC<PreferencesModalProps> = ({ onClose, onSave }) => {
  const { t, preference: languagePreference, setPreference } = useI18n();
  const [preferences, setPreferences] = useState<AppPreferences>(() => {
    const saved = loadAppPreferences();
    return { ...saved, language: languagePreference };
  });
  const [appInfo, setAppInfo] = useState<{
    version: string;
    platform: string;
    arch: string;
    dataDir: string;
    cacheDir: string;
  } | null>(null);
  const [cacheCleared, setCacheCleared] = useState(false);

  useEffect(() => {
    window.cullAPI?.getAppInfo().then((info) => setAppInfo(info)).catch(() => undefined);
  }, []);

  const setAggressiveness = (value: Aggressiveness) => {
    setPreferences((current) => ({
      ...current,
      defaultCulling: {
        ...current.defaultCulling,
        aggressiveness: value,
        ...AGGRESSIVENESS_PRESETS[value],
      },
    }));
  };

  const handleSave = () => {
    setPreference(preferences.language);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
    window.cullAPI?.setStartAtLogin(preferences.startAtLogin).catch(() => undefined);
    onSave(preferences);
  };

  const reset = () => {
    setPreferences({ ...DEFAULT_PREFERENCES, language: "system" });
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#141720] shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-6 py-4">
          <div className="flex items-center gap-2">
            <MonitorCog className="h-5 w-5 text-emerald-400" />
            <h2 className="text-base font-semibold text-zinc-100">{t("Preferências")}</h2>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-6 overflow-y-auto p-6 text-sm">
          <section>
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-400">{t("Geral")}</h3>
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-xs text-zinc-300">{t("Idioma")}</span>
                <select
                  value={preferences.language}
                  onChange={(event) =>
                    setPreferences((current) => ({
                      ...current,
                      language: event.target.value as AppPreferences["language"],
                    }))
                  }
                  className="w-full rounded-xl border border-zinc-700 bg-[#0d0f14] px-3 py-2 text-zinc-100"
                >
                  <option value="system">{t("System default")}</option>
                  <option value="pt">Português</option>
                  <option value="en">English</option>
                  <option value="fr">Français</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs text-zinc-300">{t("Aplicação externa")}</span>
                <select
                  value={preferences.externalApp}
                  onChange={(event) =>
                    setPreferences((current) => ({
                      ...current,
                      externalApp: event.target.value as AppPreferences["externalApp"],
                    }))
                  }
                  className="w-full rounded-xl border border-zinc-700 bg-[#0d0f14] px-3 py-2 text-zinc-100"
                >
                  <option>Adobe Lightroom Classic</option>
                  <option>Capture One</option>
                </select>
              </label>
            </div>
            <div className="mt-3 space-y-2">
              {([
                ["reopenLastAlbum", "Reabrir o último álbum"],
                ["startAtLogin", "Abrir CullStudio ao iniciar sessão"],
                ["showDiagnosticInfo", "Mostrar informações técnicas nas Preferências"],
              ] as const).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 text-xs text-zinc-300">
                  <input
                    type="checkbox"
                    checked={preferences[key]}
                    onChange={(event) =>
                      setPreferences((current) => ({ ...current, [key]: event.target.checked }))
                    }
                    className="rounded border-zinc-700 bg-zinc-900 text-emerald-500"
                  />
                  {t(label)}
                </label>
              ))}
            </div>
          </section>

          <section className="border-t border-zinc-800 pt-5">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-400">{t("Culling por defeito")}</h3>
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-xs text-zinc-300">{t("Modo de Culling")}</span>
                <select
                  value={preferences.defaultCulling.culling_mode}
                  onChange={(event) =>
                    setPreferences((current) => ({
                      ...current,
                      defaultCulling: {
                        ...current.defaultCulling,
                        culling_mode: event.target.value as CullingMode,
                      },
                    }))
                  }
                  className="w-full rounded-xl border border-zinc-700 bg-[#0d0f14] px-3 py-2 text-zinc-100"
                >
                  <option value="automated">{t("Automated AI Culling")}</option>
                  <option value="ai_assisted">{t("AI-Assisted Culling")}</option>
                  <option value="manual">{t("Manual Culling")}</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-xs text-zinc-300">{t("Perfil de Sessão (Critério IA)")}</span>
                <select
                  value={preferences.defaultCulling.session_profile}
                  onChange={(event) =>
                    setPreferences((current) => ({
                      ...current,
                      defaultCulling: {
                        ...current.defaultCulling,
                        session_profile: event.target.value as SessionProfile,
                      },
                    }))
                  }
                  className="w-full rounded-xl border border-zinc-700 bg-[#0d0f14] px-3 py-2 text-zinc-100"
                >
                  <option value="auto">{t("Automático (Deteção de Cena)")}</option>
                  <option value="portrait">{t("Portrait / Retrato")}</option>
                  <option value="wedding_event">{t("Casamento / Eventos")}</option>
                  <option value="landscape">{t("Landscape / Arquitetura")}</option>
                  <option value="sports_action">{t("Desporto / Ação")}</option>
                  <option value="product">{t("Produto / Detalhes")}</option>
                </select>
              </label>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {(["conservative", "balanced", "aggressive"] as Aggressiveness[]).map((value) => (
                <button
                  key={value}
                  onClick={() => setAggressiveness(value)}
                  className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                    preferences.defaultCulling.aggressiveness === value
                      ? "border-emerald-500 bg-emerald-500/10 text-emerald-300"
                      : "border-zinc-800 text-zinc-400"
                  }`}
                >
                  {value === "conservative" ? t("Conservador") : value === "balanced" ? t("Equilibrado") : t("Agressivo")}
                </button>
              ))}
            </div>
          </section>

          <section className="border-t border-zinc-800 pt-5">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-400">{t("Workflow")}</h3>
            <div className="space-y-2">
              {([
                ["includeSubfolders", "Incluir subpastas ao criar um álbum"],
                ["preserveFolderStructure", "Preservar estrutura de subpastas ao exportar"],
                ["includePairedRaw", "Incluir RAW emparelhados nas operações"],
              ] as const).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 text-xs text-zinc-300">
                  <input
                    type="checkbox"
                    checked={preferences[key]}
                    onChange={(event) =>
                      setPreferences((current) => ({ ...current, [key]: event.target.checked }))
                    }
                    className="rounded border-zinc-700 bg-zinc-900 text-emerald-500"
                  />
                  {t(label)}
                </label>
              ))}
            </div>
          </section>

          <section className="border-t border-zinc-800 pt-5">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-400">{t("Privacidade e armazenamento")}</h3>
            <p className="rounded-xl border border-zinc-800 bg-[#0d0f14] px-3 py-2 text-xs leading-5 text-zinc-400">
              {t("O processamento, o catálogo e as correções permanecem neste computador. Nenhuma fotografia é enviada para a cloud.")}{" "}
              {preferences.showDiagnosticInfo && appInfo && (
                <span className="block pt-1 text-zinc-500">
                  {t("Versão {version} · {platform}/{arch}", appInfo)}
                  <span className="block break-all">{appInfo.dataDir}</span>
                  <span className="block break-all">{appInfo.cacheDir}</span>
                </span>
              )}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => window.cullAPI?.openDataFolder().catch(() => undefined)}
                className="rounded-lg border border-zinc-700 px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
              >
                {t("Abrir pasta de dados")}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const cleared = await window.cullAPI?.clearCache();
                  setCacheCleared(cleared === true);
                }}
                className="rounded-lg border border-zinc-700 px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800"
              >
                {t("Limpar cache de miniaturas")}
              </button>
              {cacheCleared && (
                <span className="self-center text-xs text-emerald-400">{t("Cache limpa")}</span>
              )}
            </div>
          </section>
        </div>

        <div className="flex items-center justify-between border-t border-zinc-800 bg-[#11141c] px-6 py-4">
          <button
            onClick={reset}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {t("Restaurar padrões")}
          </button>
          <div className="flex gap-2">
            <button onClick={onClose} className="rounded-xl px-4 py-2 text-xs text-zinc-400 hover:text-zinc-200">
              {t("Cancelar")}
            </button>
            <button onClick={handleSave} className="rounded-xl bg-emerald-500 px-5 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400">
              {t("Guardar")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
