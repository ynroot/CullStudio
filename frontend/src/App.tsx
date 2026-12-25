import React, { useCallback, useEffect, useState } from "react";
import { api } from "./api/client";
import { HomeScreen } from "./components/HomeScreen";
import { ImportModal } from "./components/ImportModal";
import { Workspace } from "./components/Workspace";
import { I18nProvider } from "./i18n";
import { AIHealth, AlbumSummary, CullingSettings } from "./types/cull";
import { applyAppTheme, loadAppPreferences, PreferencesModal } from "./components/PreferencesModal";

interface ImportSelection {
  folderPath?: string;
  selectedFiles?: string[];
}

const AppContent: React.FC = () => {
  const [albums, setAlbums] = useState<AlbumSummary[]>([]);
  const [health, setHealth] = useState<AIHealth | null>(null);
  const [importSelection, setImportSelection] = useState<ImportSelection | undefined>(undefined);
  const [showImport, setShowImport] = useState(false);
  const [homeError, setHomeError] = useState(false);
  const [showPreferences, setShowPreferences] = useState(false);
  const [preferences, setPreferences] = useState(loadAppPreferences);
  const [activeAlbumId, setActiveAlbumId] = useState<number | null>(() => {
    const saved = loadAppPreferences();
    if (!saved.reopenLastAlbum) return null;
    const raw = window.localStorage.getItem("cullstudio.last-album-id");
    const id = Number(raw);
    return Number.isInteger(id) && id > 0 ? id : null;
  });

  const refreshHome = useCallback(async () => {
    try {
      const [h, list] = await Promise.all([api.health(), api.listAlbums()]);
      setHealth(h);
      setAlbums(list);
      // A saved "last album" may have been deleted since; never reopen
      // an album that no longer exists (the workspace would load forever).
      setActiveAlbumId((prev) => {
        if (prev !== null && !list.some((a) => a.id === prev)) {
          window.localStorage.removeItem("cullstudio.last-album-id");
          return null;
        }
        return prev;
      });
      setHomeError(false);
    } catch {
      // Backend may still be starting up; the banner offers a retry
      // and the 2.5s poll keeps trying in the background.
      setHomeError(true);
    }
  }, []);

  useEffect(() => { applyAppTheme(preferences.theme); }, [preferences.theme]);
  useEffect(() => {
    refreshHome();
    const id = window.setInterval(() => {
      if (activeAlbumId === null) refreshHome();
    }, 2500);
    return () => window.clearInterval(id);
  }, [activeAlbumId, refreshHome]);

  useEffect(() => {
    const removeListener = window.cullAPI?.onOpenPreferences(() => setShowPreferences(true));
    // Renderer fallback for Cmd/Ctrl+, so Preferences also opens with an
    // album open (and in browser dev, where there is no Electron menu).
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === ",") {
        event.preventDefault();
        setShowPreferences(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      removeListener?.();
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  useEffect(() => {
    if (activeAlbumId !== null && preferences.reopenLastAlbum) {
      window.localStorage.setItem("cullstudio.last-album-id", String(activeAlbumId));
    } else if (activeAlbumId === null && !preferences.reopenLastAlbum) {
      window.localStorage.removeItem("cullstudio.last-album-id");
    }
  }, [activeAlbumId, preferences.reopenLastAlbum]);

  const handleCreateAlbum = async (payload: {
    name: string;
    folder_path: string;
    include_subfolders: boolean;
    selected_files?: string[];
    settings: CullingSettings;
  }) => {
    const created = await api.createAlbum(payload);
    setShowImport(false);
    setImportSelection(undefined);
    await refreshHome();
    setActiveAlbumId(created.id);
  };

  const handleDeleteAlbum = async (albumId: number) => {
    await api.deleteAlbum(albumId);
    await refreshHome();
  };

  const handleCancelAlbum = async (albumId: number) => {
    await api.cancelAlbum(albumId);
    await refreshHome();
  };

  const handleWarmup = async () => {
    const res = await api.warmupModels();
    setHealth((prev) => (prev ? { ...prev, ai: res.ai } : { ok: true, ai: res.ai }));
  };

  return (
    <>
      {activeAlbumId !== null ? (
        <Workspace
          albumId={activeAlbumId}
          preferencesOpen={showPreferences}
          onOpenPreferences={() => setShowPreferences(true)}
          onBack={() => {
            setActiveAlbumId(null);
            refreshHome();
          }}
        />
      ) : (
        <>
          <HomeScreen
            albums={albums}
            health={health}
            homeError={homeError}
            onRetryHome={refreshHome}
            onOpenAlbum={setActiveAlbumId}
            onDeleteAlbum={handleDeleteAlbum}
            onCancelAlbum={handleCancelAlbum}
            onOpenImport={(selection) => {
              setImportSelection(selection);
              setShowImport(true);
            }}
            onWarmupModels={handleWarmup}
            onOpenPreferences={() => setShowPreferences(true)}
          />

          {showImport && (
            <ImportModal
              initialFolder={importSelection?.folderPath}
              initialSelectedFiles={importSelection?.selectedFiles}
              onClose={() => {
                setShowImport(false);
                setImportSelection(undefined);
              }}
              onSubmit={handleCreateAlbum}
            />
          )}
        </>
      )}

      {showPreferences && (
        <PreferencesModal
          onClose={() => setShowPreferences(false)}
          onSave={(next) => {
            setPreferences(next);
            setShowPreferences(false);
          }}
        />
      )}
    </>
  );
};

export const App: React.FC = () => (
  <I18nProvider>
    <AppContent />
  </I18nProvider>
);

export default App;
