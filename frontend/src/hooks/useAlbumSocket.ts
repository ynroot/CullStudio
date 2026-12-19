import { useEffect } from "react";
import { getApiBase, getApiToken } from "../api/client";

export interface SocketProgressEvent {
  type: "status" | "progress" | "cull_updated" | "complete" | "error";
  album_id: number;
  status?: string;
  analyzed?: number;
  total?: number;
  error?: string;
}

export function useAlbumSocket(
  albumId: number | null,
  onEvent: (ev: SocketProgressEvent) => void
): void {
  useEffect(() => {
    if (!albumId) return;
    let ws: WebSocket | null = null;
    let cancelled = false;

    (async () => {
      const base = await getApiBase();
      const token = await getApiToken();
      if (cancelled) return;
      const wsOrigin = base
        ? base.replace(/^http/, "ws")
        : `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}`;
      // Browsers cannot set headers on WebSocket: the backend accepts
      // the per-launch token as a query parameter for this route.
      ws = new WebSocket(
        `${wsOrigin}/ws/albums/${albumId}${token ? `?token=${encodeURIComponent(token)}` : ""}`
      );
      ws.onmessage = (msg) => {
        try {
          const data = JSON.parse(msg.data) as SocketProgressEvent;
          onEvent(data);
        } catch {
          // ignore
        }
      };
    })();

    return () => {
      cancelled = true;
      ws?.close();
    };
  }, [albumId, onEvent]);
}
